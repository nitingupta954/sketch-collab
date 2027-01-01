import { z } from "zod";

const id = z.string().min(1).max(100);

// finite(): JSON such as 1e999 parses to Infinity
const num = z.number().finite();
const color = z.string().optional();
const point = z.object({ x: num, y: num });
const textStyle = {
  color,
  fontSize: num.optional(),
  fontFamily: z.string().optional(),
  textAlign: z.enum(["left", "center", "right"]).optional(),
  opacity: num.optional(),
};
const segment = { id, startX: num, startY: num, endX: num, endY: num, color };

/** Everything the canvas needs to draw a shape. A shape missing one of these breaks every board it reaches. */
const shapeSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rect"), id, x: num, y: num, width: num, height: num, color }).passthrough(),
  z.object({ type: z.literal("circle"), id, centerX: num, centerY: num, radius: num, color }).passthrough(),
  z.object({ type: z.literal("diamond"), id, centerX: num, centerY: num, width: num, height: num, color }).passthrough(),
  z.object({ type: z.literal("pencil"), id, points: z.array(point).min(1), color }).passthrough(),
  z.object({ type: z.literal("arrow"), ...segment }).passthrough(),
  z.object({ type: z.literal("line"), ...segment }).passthrough(),
  z.object({ type: z.literal("text"), id, x: num, y: num, content: z.string(), ...textStyle }).passthrough(),
  z.object({ type: z.literal("image"), id, x: num, y: num, width: num, height: num, src: z.string() }).passthrough(),
]);

/** Some fields of a shape. `id` and `type` may only change as part of a complete shape. */
const partialUpdateSchema = z
  .object({
    id: z.undefined(),
    type: z.undefined(),
    x: num, y: num, width: num, height: num,
    centerX: num, centerY: num, radius: num,
    startX: num, startY: num, endX: num, endY: num,
    points: z.array(point).min(1),
    content: z.string(),
    src: z.string(),
    ...textStyle,
  })
  .partial()
  .passthrough();

const drawEventSchema = z.union([
  z.object({ shape: shapeSchema }),
  z
    .object({ updateId: id, updates: z.union([shapeSchema, partialUpdateSchema]) })
    .refine(({ updateId, updates }) => updates.id === undefined || updates.id === updateId),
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
