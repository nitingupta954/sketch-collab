import { NextRequest, NextResponse } from "next/server";
import { authenticate } from "@/lib/auth";
import { getRoomAccess } from "@/lib/roomAccess";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const { roomId } = await params;
    const access = await getRoomAccess({ id: roomId }, authenticate(req));
    if (!access.ok) {
      return NextResponse.json({ message: access.message }, { status: access.status });
    }

    return NextResponse.json({ role: access.role, canEdit: access.canEdit });
  } catch (error: any) {
    console.error("Error checking access:", error);
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}
