import { NextRequest, NextResponse } from "next/server";
import { authenticate } from "@/lib/auth";
import { findUserByEmail } from "@/lib/findUserByEmail";
import { rateLimit } from "@/lib/rateLimit";

export async function POST(req: NextRequest) {
  try {
    const callerId = authenticate(req);
    if (!callerId) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
    }
    const body = await req.json();
    const { email } = body;

    if (typeof email !== "string") {
      return NextResponse.json({ message: "Email is required" }, { status: 400 });
    }

    const limited = await rateLimit({ key: ["find-user", callerId], max: 60, windowSeconds: 15 * 60 });
    if (limited) return limited;

    const user = await findUserByEmail(email);

    if (!user) {
      return NextResponse.json({});
    }

    return NextResponse.json({ id: user.id, email: user.email, name: user.name });
  } catch (error: any) {
    console.error("Error finding user:", error);
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}
