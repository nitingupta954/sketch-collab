import { NextRequest, NextResponse } from "next/server";
import { clearAuthCookie, verifySameOrigin } from "@/lib/auth";

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ message: "Cross-site request blocked" }, { status: 403 });
  }

  const response = NextResponse.json({ message: "Signed out successfully" });
  clearAuthCookie(response, req);
  return response;
}
