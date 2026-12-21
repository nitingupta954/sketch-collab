import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@repo/db/client";
import { signinSchema } from "@repo/common/types";
import bcrypt from "bcryptjs";
import Jwt from "jsonwebtoken";
import { setAuthCookie, verifySameOrigin } from "@/lib/auth";

const JWT_SECRET = process.env.JWT_SECRET as string;

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ message: "Cross-site request blocked" }, { status: 403 });
    }

    const body = await req.json();
    const parseResult = signinSchema.safeParse(body);
    
    if (!parseResult.success) {
      return NextResponse.json({ message: "Invalid format", error: parseResult.error.issues }, { status: 400 });
    }
    
    const { username, password } = parseResult.data;

    const user = await prismaClient.user.findUnique({ where: { email: username }, include: { rooms: true } });
    if (!user) {
      return NextResponse.json({ message: "User not found" }, { status: 404 });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return NextResponse.json({ message: "Invalid credentials" }, { status: 401 });
    }

    const token = Jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "7d" });

    const { password: _password, ...safeUser } = user;
    const response = NextResponse.json({ user: safeUser });
    setAuthCookie(response, req, token);

    return response;
  } catch (error: any) {
    console.error("Error signing in user:", error);
    return NextResponse.json({ message: "Internal server error during signin", error: error.message }, { status: 500 });
  }
}
