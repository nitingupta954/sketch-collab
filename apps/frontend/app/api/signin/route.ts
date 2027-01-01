import { NextRequest, NextResponse } from "next/server";
import { signinSchema } from "@repo/common/types";
import { randomUUID } from "crypto";
import bcrypt from "bcryptjs";
import Jwt from "jsonwebtoken";
import { setAuthCookie, verifySameOrigin } from "@/lib/auth";
import { findUserByEmail } from "@/lib/findUserByEmail";
import { clientIp, rateLimit } from "@/lib/rateLimit";

const JWT_SECRET = process.env.JWT_SECRET as string;

// Compared against when the email is unknown, so both failures take about the same time.
const dummyHash = bcrypt.hash(randomUUID(), 10);

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ message: "Cross-site request blocked" }, { status: 403 });
    }

    const body = await req.json();
    const parseResult = signinSchema.safeParse(body);
    
    if (!parseResult.success) {
      return NextResponse.json({ message: parseResult.error.issues[0]?.message ?? "Invalid format", error: parseResult.error.issues }, { status: 400 });
    }
    
    const { username, password } = parseResult.data;

    // Counted per email and IP together, so a stranger can't lock someone out of their account
    const ip = clientIp(req);
    const limited = await rateLimit(
      { key: ["signin", ip, username.toLowerCase()], max: 10, windowSeconds: 15 * 60 },
      { key: ["signin", ip], max: 100, windowSeconds: 15 * 60 }
    );
    if (limited) return limited;

    const user = await findUserByEmail(username);
    const isPasswordValid = await bcrypt.compare(password, user?.password ?? (await dummyHash));
    if (!user || !isPasswordValid) {
      return NextResponse.json({ message: "Invalid email or password" }, { status: 401 });
    }

    const token = Jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "7d" });

    const { password: _password, ...safeUser } = user;
    const response = NextResponse.json({ user: safeUser });
    setAuthCookie(response, req, token);

    return response;
  } catch (error: any) {
    console.error("Error signing in user:", error);
    return NextResponse.json({ message: "Internal server error during signin" }, { status: 500 });
  }
}
