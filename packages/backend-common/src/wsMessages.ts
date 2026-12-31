import { z } from "zod";

const id = z.string().min(1).max(100);

const drawEventSchema = z.union([
  z.object({
    shape: z
      .object({
        id,
        type: z.enum(["rect", "circle", "pencil", "diamond", "arrow", "line", "text", "image"]),
      })
      .passthrough(),
  }),
  z.object({ updateId: id, updates: z.record(z.unknown()) }),
  z.object({ eraseId: id }),
  z.object({ reorder: z.array(id) }),
]);

/** `message` stays a JSON string on the wire and in the DB; this checks what is inside it. */
const drawMessageSchema = z.string().refine((raw) => {
  try {
    return drawEventSchema.safeParse(JSON.parse(raw)).success;
  } catch {
    return false;
  }
}, "Invalid drawing event");

/** Every message a client may send to the WebSocket server. */
export const clientMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("authenticate"), token: z.string() }),
  z.object({ type: z.literal("join_room"), roomId: id }),
  z.object({ type: z.literal("leave_room"), roomId: id }),
  z.object({ type: z.literal("permission_changed"), roomId: id, userId: id }),
  z.object({ type: z.literal("chat"), roomId: id, message: drawMessageSchema }),
]);
