import { randomUUID } from "crypto";
import { Redis } from "ioredis";

/** `onlyUserId` limits delivery to one person's sockets. `payload` is the text sent to the browser. */
export interface RoomEvent {
    roomId: string;
    payload: string;
    onlyUserId?: string;
}

const CHANNEL_PREFIX = "sketchcollab:room:";
const serverId = randomUUID();
const channel = (roomId: string) => CHANNEL_PREFIX + roomId;

let publisher: Redis | null = null;
let subscriber: Redis | null = null;
let deliverLocally: (event: RoomEvent) => void = () => {};

/**
 * Connects this server to the others through Redis. Without REDIS_URL the bus only
 * delivers to this process, which is correct for a single server.
 */
export function startRoomBus(deliver: (event: RoomEvent) => void, localRoomIds: () => string[]) {
    deliverLocally = deliver;

    const url = process.env.REDIS_URL;
    if (!url) {
        console.log("ℹ️  REDIS_URL is not set: running as a single WebSocket server.");
        return;
    }

    // Fail fast while Redis is away instead of queueing: people on this server keep working,
    // and the "ready" handler below subscribes again once it is back.
    const options = { enableOfflineQueue: false, autoResubscribe: false, maxRetriesPerRequest: 1 };
    publisher = new Redis(url, options);
    subscriber = new Redis(url, options);

    publisher.on("error", (err) => console.warn("⚠️ Redis publisher error:", err.message));
    subscriber.on("error", (err) => console.warn("⚠️ Redis subscriber error:", err.message));

    subscriber.on("ready", () => {
        console.log("🔗 Connected to Redis");
        const rooms = localRoomIds();
        if (rooms.length > 0) {
            subscriber!.subscribe(...rooms.map(channel)).catch((err) =>
                console.warn("⚠️ Redis resubscribe failed:", err.message)
            );
        }
    });

    subscriber.on("message", (_channel, raw) => {
        try {
            const { from, ...event } = JSON.parse(raw) as RoomEvent & { from: string };
            if (from !== serverId) deliverLocally(event);
        } catch (err) {
            console.warn("⚠️ Ignored a malformed Redis message:", err);
        }
    });
}

/** Sends an event to everyone in the room, on this server and on the others. */
export function publishRoomEvent(event: RoomEvent) {
    deliverLocally(event);
    publisher?.publish(channel(event.roomId), JSON.stringify({ ...event, from: serverId })).catch((err) =>
        console.warn("⚠️ Redis publish failed:", err.message)
    );
}

export async function subscribeRoom(roomId: string) {
    try {
        await subscriber?.subscribe(channel(roomId));
    } catch (err) {
        console.warn("⚠️ Redis subscribe failed:", err instanceof Error ? err.message : err);
    }
}

export function unsubscribeRoom(roomId: string) {
    subscriber?.unsubscribe(channel(roomId)).catch((err) =>
        console.warn("⚠️ Redis unsubscribe failed:", err.message)
    );
}

export function stopRoomBus() {
    publisher?.disconnect();
    subscriber?.disconnect();
}
