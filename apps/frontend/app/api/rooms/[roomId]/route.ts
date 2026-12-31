import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@repo/db/client";
import { authenticate } from "@/lib/auth";
import { getRoomAccess } from "@/lib/roomAccess";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const { roomId } = await params;
    const access = await getRoomAccess({ slug: roomId }, authenticate(req));
    if (!access.ok) {
      return NextResponse.json({ message: access.message }, { status: access.status });
    }
    // The passcode is only ever shown to the room owner.
    const room = { ...access.room, passcode: access.role === "admin" ? access.room.passcode : "" };

    const messages = await prismaClient.chat.findMany({
      where: { roomId: room.id },
      orderBy: { createdAt: "desc" },
      take: 100, // Fetch latest 100 messages
    });

    return NextResponse.json({ room, messages });
  } catch (error: any) {
    console.error("Error fetching room:", error);
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const userId = authenticate(req);
    if (!userId) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 403 });
    }

    const { roomId } = await params;
    if (!roomId) {
      return NextResponse.json({ message: "roomId is required" }, { status: 400 });
    }

    const room = await prismaClient.room.findFirst({
      where: {
        OR: [{ id: roomId }, { slug: roomId }],
      },
    });

    if (!room) {
      return NextResponse.json({ message: "Room not found" }, { status: 404 });
    }

    if (room.adminId !== userId) {
      return NextResponse.json(
        { message: "Only the room owner can delete this room" },
        { status: 403 }
      );
    }

    await prismaClient.room.delete({
      where: { id: room.id },
    });

    return NextResponse.json({
      message: "Room deleted successfully",
      roomId: room.id,
    });
  } catch (error: any) {
    console.error("Error deleting room:", error);
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}
