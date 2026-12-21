import { NextRequest, NextResponse } from "next/server";
import Jwt from "jsonwebtoken";
import { authenticate } from "@/lib/auth";

export const dynamic = "force-dynamic";

const JWT_SECRET = process.env.JWT_SECRET as string;

/** Issues a short-lived WebSocket-only token for cross-origin WebSocket deployments. */
export async function GET(req: NextRequest) {
  const userId = authenticate(req);
  if (!userId || !JWT_SECRET) {
    return NextResponse.json(
      { token: null },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const token = Jwt.sign({ userId, purpose: "ws" }, JWT_SECRET, {
    expiresIn: "60s",
  });

  return NextResponse.json(
    { token },
    { headers: { "Cache-Control": "no-store" } }
  );
}
