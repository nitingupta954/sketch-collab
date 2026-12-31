import { randomUUID } from "crypto";
import { prismaClient } from "@repo/db/client";
import { applyDrawEvent, type StoredShape } from "@repo/backend-common/history";

/** How many events a room collects before its history is considered for compaction. */
const COMPACT_EVERY = Number(process.env.HISTORY_COMPACT_EVERY) || 200;
/** Newer rows are left alone, so a write still in flight can never sort before the compacted rows. */
const SETTLE_MS = Number(process.env.HISTORY_SETTLE_MS) || 60_000;
const BATCH = 1000;

const eventsSinceCheck = new Map<string, number>();
const running = new Set<string>();

/**
 * Replaces a room's old draw events with one `{ shape }` row per shape still on the board.
 * Rows keep the normal event format, so every reader handles them without changes.
 * Returns the number of rows removed.
 */
export async function compactRoom(roomId: string): Promise<number> {
    const cutoff = new Date(Date.now() - SETTLE_MS);
    const settled = { roomId, createdAt: { lt: cutoff } };

    if ((await prismaClient.chat.count({ where: settled })) < COMPACT_EVERY) return 0;

    return prismaClient.$transaction(async (tx) => {
        // Only one server may compact a room at a time. Released when the transaction ends.
        const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
            SELECT pg_try_advisory_xact_lock(hashtextextended(${roomId}, 0)) AS locked`;
        if (!lock?.locked) return 0;

        const room = await tx.room.findUnique({ where: { id: roomId }, select: { adminId: true } });
        if (!room) return 0;

        const rows = await tx.chat.findMany({
            where: settled,
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true, message: true, createdAt: true }
        });

        const shapes = new Map<string, StoredShape>();
        const folded = rows.filter((row) => applyDrawEvent(shapes, row.message));
        const last = folded[folded.length - 1];
        const removed = folded.length - shapes.size;
        // A board that is mostly live shapes gains nothing from being rewritten
        if (!last || removed < COMPACT_EVERY / 2) return 0;

        for (let i = 0; i < folded.length; i += BATCH) {
            await tx.chat.deleteMany({ where: { id: { in: folded.slice(i, i + BATCH).map((row) => row.id) } } });
        }

        // Distinct, increasing timestamps keep the layer order and stay before every newer event.
        // The room owner is the author, so deleting a collaborator's account cannot erase the board.
        const base = last.createdAt.getTime() - shapes.size;
        const compacted = [...shapes.values()].map((shape, i) => ({
            id: randomUUID(),
            roomId,
            userId: room.adminId,
            message: JSON.stringify({ shape }),
            createdAt: new Date(base + i + 1)
        }));
        for (let i = 0; i < compacted.length; i += BATCH) {
            await tx.chat.createMany({ data: compacted.slice(i, i + BATCH) });
        }
        return removed;
    }, { timeout: 60_000 });
}

function compactInBackground(roomId: string) {
    if (running.has(roomId)) return;
    running.add(roomId);
    compactRoom(roomId)
        .then((removed) => {
            if (removed > 0) console.log(`🧹 Compacted room ${roomId}: removed ${removed} old events`);
        })
        .catch((err) => console.error(`❌ Could not compact room ${roomId}:`, err))
        .finally(() => running.delete(roomId));
}

/** The first join on this server checks the room, which also catches boards that grew before compaction existed. */
export function onRoomJoined(roomId: string) {
    if (eventsSinceCheck.has(roomId)) return;
    eventsSinceCheck.set(roomId, 0);
    compactInBackground(roomId);
}

export function onEventSaved(roomId: string) {
    const count = (eventsSinceCheck.get(roomId) ?? 0) + 1;
    if (count >= COMPACT_EVERY) {
        eventsSinceCheck.set(roomId, 0);
        compactInBackground(roomId);
    } else {
        eventsSinceCheck.set(roomId, count);
    }
}

export function onRoomEmpty(roomId: string) {
    eventsSinceCheck.delete(roomId);
}
