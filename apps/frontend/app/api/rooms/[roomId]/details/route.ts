import { NextRequest, NextResponse } from "next/server";
import { prismaClient } from "@repo/db/client";
import { authenticate } from "@/lib/auth";
import { getRoomAccess } from "@/lib/roomAccess";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ roomId: string }> }
) {
  try {
    const userId = authenticate(req);
    if (!userId) {
      return NextResponse.json({ message: "User not authorized" }, { status: 403 });
    }

    const { roomId } = await params;
    const access = await getRoomAccess({ id: roomId }, userId);
    if (!access.ok) {
      return NextResponse.json({ message: access.message }, { status: access.status });
    }

    const room = await prismaClient.room.findUnique({
      where: { id: roomId },
      include: {
        admin: true,
        collaborators: {
          include: {
            user: true,
          }
        }
      }
    });

    if (!room) {
      return NextResponse.json({ message: "Room not found" }, { status: 404 });
    }

    const sanitizeUser = (u: any) => {
      if (!u) return u;
      const { password, ...safe } = u;
      return safe;
    };

    const safeRoom = {
      ...room,
      passcode: room.adminId === userId ? room.passcode : "",
      hasPasscode: Boolean(room.passcode),
      admin: sanitizeUser(room.admin),
      collaborators: (room.collaborators || []).map((c: any) => ({
        ...c,
        user: sanitizeUser(c.user),
      })),
    };

    return NextResponse.json({ room: safeRoom });
  } catch (error: any) {
    console.error("Error fetching room details:", error);
    return NextResponse.json({ message: "Internal server error" }, { status: 500 });
  }
}
