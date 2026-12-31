import { prismaClient } from "@repo/db/client";

export type RoomRole = "admin" | "collaborator" | "viewer";

/**
 * Single source of truth for "may this user read this room, and may they edit it?".
 * Open rooms (no passcode) are readable by anyone as a viewer; protected rooms only by
 * the admin and people who already joined.
 */
export async function getRoomAccess(where: { id: string } | { slug: string }, userId: string | null) {
  const room = await prismaClient.room.findUnique({ where });
  if (!room) {
    return { ok: false as const, status: 404, message: "Room not found" };
  }

  if (userId && room.adminId === userId) {
    return { ok: true as const, room, role: "admin" as RoomRole, canEdit: true };
  }

  const collaborator = userId
    ? await prismaClient.collaborator.findUnique({
        where: { roomId_userId: { roomId: room.id, userId } },
      })
    : null;
  if (collaborator) {
    return { ok: true as const, room, role: "collaborator" as RoomRole, canEdit: collaborator.canEdit };
  }

  if (room.passcode) {
    return { ok: false as const, status: 403, message: "Passcode required" };
  }
  return { ok: true as const, room, role: "viewer" as RoomRole, canEdit: false };
}
