import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@repo/db/client";
import { CreateUserSchema } from "@repo/common/types";
import bcrypt from "bcryptjs";
import { verifySameOrigin } from "@/lib/auth";
import { findUserByEmail } from "@/lib/findUserByEmail";
import { clientIp, rateLimit } from "@/lib/rateLimit";

export async function POST(req: NextRequest) {
  try {
    if (!verifySameOrigin(req)) {
      return NextResponse.json({ message: "Cross-site request blocked" }, { status: 403 });
    }
    const body = await req.json();
    const parseResult = CreateUserSchema.safeParse(body);
    
    if (!parseResult.success) {
      return NextResponse.json({ message: parseResult.error.issues[0]?.message ?? "Invalid format", error: parseResult.error.issues }, { status: 400 });
    }
    
    const { username, password, firstName, lastName } = parseResult.data;

    const limited = await rateLimit({ key: ["signup", clientIp(req)], max: 20, windowSeconds: 60 * 60 });
    if (limited) return limited;

    const existingUser = await findUserByEmail(username);
    
    if (existingUser) {
      return NextResponse.json({ message: "User already exists" }, { status: 400 });
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = await prismaClient.user.create({
      data: { email: username, password: hashedPassword, name: `${firstName} ${lastName}`, photo: "" },
    });
    
    return NextResponse.json({ message: "User signed up successfully", userId: user.id }, { status: 201 });
  } catch (error: any) {
    console.error("Error creating user:", error);
    if (error.code === "P2002") {
      return NextResponse.json({ message: "User with this email already exists" }, { status: 400 });
    }
    return NextResponse.json({
      message: "An error occurred while creating the user",
    }, { status: 500 });
  }
}
