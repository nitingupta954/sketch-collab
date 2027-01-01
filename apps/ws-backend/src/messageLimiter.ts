import type { RawData, WebSocket } from "ws";

const BURST = 200;
const MESSAGES_PER_SECOND = 50;
const MAX_WAITING_MESSAGES = 100;
const MAX_WAITING_BYTES = 1024 * 1024;

function byteLength(data: RawData): number {
    return Array.isArray(data) ? data.reduce((sum, part) => sum + part.length, 0) : data.byteLength;
}

/**
 * Handles a socket's messages one at a time, in order, and at a limited rate (token bucket).
 * Messages over the limit wait instead of being dropped, because each one is someone's drawing.
 * When too many wait, the socket is paused, so a flood stays on the sender's side, not in memory here.
 */
export function handleMessagesInOrder(ws: WebSocket, handle: (data: RawData) => Promise<void>) {
    let queue = Promise.resolve();
    let waitingMessages = 0;
    let waitingBytes = 0;
    let tokens = BURST;
    let refilledAt = performance.now();

    async function takeToken() {
        const now = performance.now();
        tokens = Math.min(BURST, tokens + ((now - refilledAt) / 1000) * MESSAGES_PER_SECOND);
        refilledAt = now;
        // May go below zero: the wait is how long it takes to get back to zero
        tokens--;
        if (tokens < 0) {
            await new Promise((resolve) => setTimeout(resolve, (-tokens / MESSAGES_PER_SECOND) * 1000));
        }
    }

    const isOverfull = () => waitingMessages > MAX_WAITING_MESSAGES || waitingBytes > MAX_WAITING_BYTES;

    ws.on("message", (data: RawData) => {
        const size = byteLength(data);
        waitingMessages++;
        waitingBytes += size;
        if (isOverfull()) ws.pause();

        queue = queue
            .then(takeToken)
            .then(() => handle(data))
            .catch((err) => console.error("❌ WebSocket message handler failed:", err))
            .then(() => {
                waitingMessages--;
                waitingBytes -= size;
                if (ws.isPaused && !isOverfull()) ws.resume();
            });
    });
}
