import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@repo/db/client";
import { authenticate } from "@/lib/auth";
import { generatePasscode } from "@/lib/passcode";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const adminId = authenticate(req);
    if (!adminId) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
    }

    const { roomId } = await params;
    const room = await prismaClient.room.findUnique({ where: { id: roomId } });

    if (!room) {
      return NextResponse.json({ message: "Room not found" }, { status: 404 });
    }

    if (room.adminId !== adminId) {
      return NextResponse.json({ message: "Only room owner can update passcode" }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const enabled = typeof body.enabled === "boolean" ? body.enabled : true;

    const nextPasscode = enabled ? generatePasscode() : "";

    const updated = await prismaClient.room.update({
      where: { id: roomId },
      data: { passcode: nextPasscode },
      select: { id: true, passcode: true },
    });

    return NextResponse.json({ passcode: updated.passcode });
  } catch (error: any) {
    console.error("Error updating passcode:", error);
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}
