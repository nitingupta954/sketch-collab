import http from "http";
import { WebSocketServer, WebSocket, RawData } from "ws";
import jwt from "jsonwebtoken";
import { JWT_SECRET } from "@repo/backend-common/config";
import { clientMessageSchema } from "@repo/backend-common/ws";
import { prismaClient } from "@repo/db/client";
import { handleMessagesInOrder } from "./messageLimiter.js";
import { onEventSaved, onRoomEmpty, onRoomJoined } from "./history.js";
import { publishRoomEvent, startRoomBus, stopRoomBus, subscribeRoom, unsubscribeRoom } from "./roomBus.js";

const PORT = Number(process.env.PORT) || 8088;

if (!JWT_SECRET) {
    console.warn("⚠️  JWT_SECRET is not set. Authenticated WebSocket actions will fail.");
}
if (!process.env.DATABASE_URL) {
    console.warn("⚠️  DATABASE_URL is not set. Room and chat persistence will fail.");
}

const server = http.createServer((req, res) => {
    const pathname = (req.url || "/").split("?")[0];
    if (pathname === "/" || pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ status: "ok", service: "ws-backend" }));
        return;
    }

    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Not found" }));
});

// Images travel as base64 inside a message, so the cap is generous but far below the 100 MiB default.
const MAX_PAYLOAD_BYTES = 10 * 1024 * 1024;
const HEARTBEAT_MS = 25000;

const wss = new WebSocketServer({ server, maxPayload: MAX_PAYLOAD_BYTES });

interface UserConnection {
    ws: WebSocket;
    rooms: string[];
    userId: string | null;
}

let users: UserConnection[] = [];

startRoomBus(
    ({ roomId, payload, onlyUserId }) => {
        users.forEach((u) => {
            if (u.rooms.includes(roomId) && (!onlyUserId || u.userId === onlyUserId)) {
                u.ws.send(payload);
            }
        });
    },
    () => [...new Set(users.flatMap((u) => u.rooms))]
);

/** Call after a socket left a room, to stop listening once nobody here is in it. */
function releaseRoomIfEmpty(roomId: string) {
    if (users.some((u) => u.rooms.includes(roomId))) return;
    unsubscribeRoom(roomId);
    onRoomEmpty(roomId);
}

/* -------------------------------------------------------------------------- */
/*                          TOKEN VALIDATION (JWT)                            */
/* -------------------------------------------------------------------------- */

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

function getCookieValue(cookieHeader: string | undefined, name: string): string {
    if (!cookieHeader) return "";
    for (const part of cookieHeader.split(";")) {
        const eqIdx = part.indexOf("=");
        if (eqIdx === -1) continue;
        const key = part.slice(0, eqIdx).trim();
        if (key === name) {
            const raw = part.slice(eqIdx + 1).trim();
            try {
                return decodeURIComponent(raw);
            } catch {
                return raw;
            }
        }
    }
    return "";
}

function validateToken(token: string, requiredPurpose?: "ws"): string | null {
    if (!token) return null;
    if (!JWT_SECRET) {
        console.warn("⚠️ Cannot verify WebSocket token: JWT_SECRET is not set.");
        return null;
    }
    try {
        const decoded: any = jwt.verify(token, JWT_SECRET);
        if (requiredPurpose) {
            if (decoded?.purpose !== requiredPurpose) return null;
        } else if (decoded?.purpose === "ws") {
            return null;
        }
        return decoded?.userId || null;
    } catch (err) {
        console.warn("⚠️ WebSocket token verification failed:", err instanceof Error ? err.message : String(err));
        return null;
    }
}

/* -------------------------------------------------------------------------- */
/*                          WEBSOCKET CONNECTION START                        */
/* -------------------------------------------------------------------------- */

wss.on("connection", async function connection(ws: WebSocket, request) {
    console.log("🌐 Incoming WebSocket connection...");

    // Must be attached first: without a listener, one malformed or oversized frame
    // is an uncaught "error" event and takes the whole process down.
    ws.on("error", (err) => {
        console.warn("⚠️ WebSocket client error:", err.message);
    });

    const origin = request.headers.origin;
    if (ALLOWED_ORIGINS.length > 0 && (!origin || !ALLOWED_ORIGINS.includes(origin))) {
        ws.close(1008, "Origin not allowed");
        return;
    }

    const cookieToken = getCookieValue(request.headers.cookie, "token");
    let userId = validateToken(cookieToken);

    if (!userId) {
        console.log("👤 Anonymous WebSocket user connected");
    } else {
        console.log(`✅ Authenticated WebSocket user (cookie): ${userId}`);
    }

    const conn: UserConnection = { userId, rooms: [], ws };
    users.push(conn);

    /* ---------------------------------------------------------------------- */
    /*                              MESSAGE HANDLER                            */
    /* ---------------------------------------------------------------------- */

    // One message at a time per socket: a client that reconnects sends its unsaved edits in a
    // burst, and they must be saved in the order they were drawn.
    handleMessagesInOrder(ws, handleMessage);

    async function handleMessage(data: RawData) {
        let json: unknown;
        try {
            json = JSON.parse(data.toString());
        } catch (err) {
            console.error("❌ WebSocket JSON Parsing Error:", err);
            ws.send(JSON.stringify({ type: "error", message: "Invalid JSON format" }));
            return;
        }

        const result = clientMessageSchema.safeParse(json);
        if (!result.success) {
            ws.send(JSON.stringify({ type: "error", message: "Invalid message" }));
            return;
        }
        const parsed = result.data;

        try {
            if (parsed.type === "authenticate") {
                const verifiedUserId = validateToken(parsed.token, "ws");
                if (verifiedUserId) {
                    userId = verifiedUserId;
                    conn.userId = verifiedUserId;
                    console.log(`✅ Authenticated WebSocket user (ticket): ${userId}`);
                }
                ws.send(JSON.stringify({ type: "authenticated", authenticated: Boolean(verifiedUserId) }));
                return;
            }

            const { roomId } = parsed;

            /* ------------------------------ JOIN ROOM ----------------------------- */
            if (parsed.type === "join_room") {
                console.log(`➡️ join_room request user=${userId || 'anonymous'} room=${roomId}`);

                const room = await prismaClient.room.findUnique({
                    where: { id: roomId }
                });

                if (!room) {
                    ws.send(JSON.stringify({ type: "error", message: "Room not found" }));
                    return;
                }

                if (room.passcode) {
                    if (!userId) {
                        ws.send(JSON.stringify({ type: "error", message: "Passcode required to join" }));
                        return;
                    }
                    const isCollaborator = await prismaClient.collaborator.findFirst({
                        where: { roomId, userId }
                    });
                    const isAdmin = room.adminId === userId;
                    if (!isCollaborator && !isAdmin) {
                        ws.send(JSON.stringify({ type: "error", message: "Passcode required to join" }));
                        return;
                    }
                }

                const user = users.find((u) => u.ws === ws);
                if (user && !user.rooms.includes(roomId)) {
                    user.rooms.push(roomId);
                }
                if (user) {
                    // Wait, so nothing another server sends after join_success is missed
                    await subscribeRoom(roomId);
                    onRoomJoined(roomId);
                }

                ws.send(JSON.stringify({ type: "join_success", roomId }));
                console.log(`👥 User ${userId} joined room ${roomId}`);
                return;
            }

            /* ------------------------------ LEAVE ROOM ---------------------------- */
            if (parsed.type === "leave_room") {
                const user = users.find((u) => u.ws === ws);
                if (user) {
                    user.rooms = user.rooms.filter((r) => r !== roomId);
                    releaseRoomIfEmpty(roomId);
                }
                console.log(`🏃 User ${userId} left room ${roomId}`);
                return;
            }

            /* ------------------------- PERMISSION CHANGED -------------------------- */
            // The owner's client sends this after the REST API saved a new role. It is only a
            // hint: the value sent on comes from the DB, and only the owner may trigger it.
            if (parsed.type === "permission_changed") {
                const targetUserId = parsed.userId;
                const room = await prismaClient.room.findUnique({ where: { id: roomId } });
                if (!userId || room?.adminId !== userId) {
                    ws.send(JSON.stringify({ type: "error", message: "Only the room owner can change permissions" }));
                    return;
                }

                const collaborator = await prismaClient.collaborator.findUnique({
                    where: { roomId_userId: { roomId, userId: targetUserId } }
                });
                publishRoomEvent({
                    roomId,
                    onlyUserId: targetUserId,
                    payload: JSON.stringify({
                        type: "permission_updated",
                        roomId,
                        canEdit: collaborator?.canEdit ?? false
                    })
                });
                return;
            }

            /* ------------------------------- DRAW / CHAT --------------------------- */
            if (parsed.type === "chat") {
                const { message } = parsed;

                if (!userId) {
                    ws.send(JSON.stringify({ type: "error", message: "Unauthorized user" }));
                    return;
                }

                // Validate user exists
                const dbUser = await prismaClient.user.findUnique({
                    where: { id: userId }
                });
                if (!dbUser) {
                    ws.send(JSON.stringify({ type: "error", message: "Unauthorized user" }));
                    return;
                }

                // Validate room
                const dbRoom = await prismaClient.room.findUnique({
                    where: { id: roomId }
                });
                if (!dbRoom) {
                    ws.send(JSON.stringify({ type: "error", message: "Room not found" }));
                    return;
                }

                // Check if user can edit room
                const isCollaborator = await prismaClient.collaborator.findFirst({
                    where: { roomId, userId }
                });

                const isAdmin = dbRoom.adminId === userId;

                if (!isAdmin && (!isCollaborator || !isCollaborator.canEdit)) {
                    ws.send(JSON.stringify({
                        type: "error",
                        message: "You do not have permission to edit this room"
                    }));
                    return;
                }

                // Save drawing/chat event
                await prismaClient.chat.create({
                    data: {
                        roomId,
                        message,
                        userId
                    }
                });

                console.log(`💬 Saved drawing for room ${roomId}`);

                // Broadcast to all room members
                publishRoomEvent({ roomId, payload: JSON.stringify({ type: "chat", message, roomId }) });
                onEventSaved(roomId);

                console.log(`📡 Broadcasted drawing to room ${roomId}`);
                return;
            }

        } catch (err) {
            console.error(`❌ WebSocket Error for user ${userId}:`, err);
            ws.send(JSON.stringify({ type: "error", message: "Internal server error" }));
        }
    }

    /* ---------------------------------------------------------------------- */
    /*                          DISCONNECT HANDLER                             */
    /* ---------------------------------------------------------------------- */

    ws.on("close", () => {
        console.log(`❌ User disconnected: ${userId}`);
        users = users.filter((u) => u.ws !== ws);
        conn.rooms.forEach(releaseRoomIfEmpty);
    });

    /* ---------------------------------------------------------------------- */
    /*                         HEARTBEAT KEEP ALIVE                            */
    /* ---------------------------------------------------------------------- */

    // Protocol-level ping: keeps proxies from closing idle sockets, and browsers answer
    // with a pong automatically, so a missing pong means the client is gone.
    let isAlive = true;
    ws.on("pong", () => {
        isAlive = true;
    });

    const keepAlive = setInterval(() => {
        // While paused for sending too fast, its pongs are not read, so a missing one means nothing
        if (ws.isPaused) {
            isAlive = true;
            return;
        }
        if (!isAlive) {
            ws.terminate();
            return;
        }
        isAlive = false;
        ws.ping();
    }, HEARTBEAT_MS);

    ws.on("close", () => clearInterval(keepAlive));
});

server.listen(PORT, "0.0.0.0", () => {
    console.log(`🚀 WebSocket Server running on port ${PORT}`);
});

function shutdown() {
    console.log("🛑 Shutting down WebSocket server...");
    wss.clients.forEach((client) => {
        if (client.readyState === WebSocket.OPEN) {
            client.close(1001, "Server shutting down");
        }
    });
    wss.close(() => {
        stopRoomBus();
        server.close(() => {
            prismaClient.$disconnect().finally(() => process.exit(0));
        });
    });
    setTimeout(() => process.exit(0), 5000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
