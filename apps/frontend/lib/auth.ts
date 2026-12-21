import { NextRequest, NextResponse } from "next/server";
import jwt, { JwtPayload } from "jsonwebtoken";

const JWT_SECRET = process.env.JWT_SECRET as string;

export const SESSION_COOKIE_NAME = "token";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

/** Returns true when the incoming request arrived over HTTPS (including reverse proxies). */
export function isSecureRequest(req: NextRequest): boolean {
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  return forwardedProto === "https" || req.nextUrl.protocol === "https:";
}

/** Rejects browser cross-site mutating requests via Sec-Fetch-Site and Origin/Host checks. */
export function verifySameOrigin(req: NextRequest): boolean {
  const fetchSite = req.headers.get("sec-fetch-site");
  if (fetchSite === "cross-site") {
    return false;
  }

  const originHeader = req.headers.get("origin");
  if (originHeader) {
    const expectedHost =
      req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() ||
      req.headers.get("host") ||
      req.nextUrl.host;
    try {
      const originHost = new URL(originHeader).host;
      if (originHost !== expectedHost) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

export function setAuthCookie(res: NextResponse, req: NextRequest, token: string) {
  res.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export function clearAuthCookie(res: NextResponse, req: NextRequest) {
  res.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: isSecureRequest(req),
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

/** Authenticates API requests from the httpOnly session cookie and enforces same-origin on mutations. */
export function authenticate(req: NextRequest): string | null {
  const method = req.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
    if (!verifySameOrigin(req)) {
      return null;
    }
  }

  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (!token || !JWT_SECRET) {
    return null;
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as JwtPayload;
    if (!decoded.userId || decoded.purpose === "ws") {
      return null;
    }
    return decoded.userId;
  } catch {
    return null;
  }
}
