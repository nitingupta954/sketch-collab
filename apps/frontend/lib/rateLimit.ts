import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@repo/db/client";

interface Limit {
  /** What is counted, e.g. ["signin", ip]. Stored hashed, so the table holds no emails or IPs. */
  key: string[];
  max: number;
  windowSeconds: number;
}

/** Vercel sets this header itself. Behind another proxy, make sure it replaces what the client sent. */
export function clientIp(req: NextRequest): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** Counts one attempt. Returns the seconds to wait if that was one too many, otherwise 0. */
async function countAttempt({ key, max, windowSeconds }: Limit): Promise<number> {
  const id = createHash("sha256").update(JSON.stringify(key)).digest("hex");
  // One statement, so attempts sent at the same moment can't slip past the limit
  const [row] = await prismaClient.$queryRaw<{ count: number; secondsLeft: number }[]>`
    INSERT INTO "RateLimit" ("key", "count", "resetAt")
    VALUES (${id}, 1, (NOW() AT TIME ZONE 'UTC') + ${windowSeconds}::int * INTERVAL '1 second')
    ON CONFLICT ("key") DO UPDATE SET
      "count" = CASE WHEN "RateLimit"."resetAt" <= (NOW() AT TIME ZONE 'UTC') THEN 1 ELSE "RateLimit"."count" + 1 END,
      "resetAt" = CASE WHEN "RateLimit"."resetAt" <= (NOW() AT TIME ZONE 'UTC') THEN EXCLUDED."resetAt" ELSE "RateLimit"."resetAt" END
    RETURNING "count", CEIL(EXTRACT(EPOCH FROM "resetAt" - (NOW() AT TIME ZONE 'UTC')))::int AS "secondsLeft"`;
  return row && row.count > max ? Math.max(row.secondsLeft, 1) : 0;
}

/**
 * Counts this request against every limit. Returns the 429 response to send if one is exceeded,
 * otherwise null. Counters live in the database because serverless instances share no memory.
 */
export async function rateLimit(...limits: Limit[]): Promise<NextResponse | null> {
  try {
    const waits = await Promise.all(limits.map(countAttempt));
    // Now and then, clear out counters that have expired
    if (Math.random() < 0.01) {
      await prismaClient.rateLimit.deleteMany({ where: { resetAt: { lt: new Date() } } });
    }

    const wait = Math.max(...waits);
    if (wait === 0) return null;
    const minutes = Math.ceil(wait / 60);
    return NextResponse.json(
      { message: `Too many attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.` },
      { status: 429, headers: { "Retry-After": String(wait) } }
    );
  } catch (error) {
    // A broken counter must not lock everyone out
    console.error("Rate limit check failed:", error);
    return null;
  }
}
