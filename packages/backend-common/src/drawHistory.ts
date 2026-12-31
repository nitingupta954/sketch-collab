export type StoredShape = { id: string } & Record<string, unknown>;

/**
 * Applies one stored draw event to `shapes`, whose insertion order is the layer order.
 * Returns false when the text is not a draw event, so callers can leave that row alone.
 *
 * Both the board loader and the server's history compaction use this, which is what
 * guarantees that compacting a room does not change what people see.
 */
export function applyDrawEvent(shapes: Map<string, StoredShape>, message: string): boolean {
  let event: any;
  try {
    event = JSON.parse(message);
  } catch {
    return false;
  }
  if (!event || typeof event !== "object") return false;

  if (Array.isArray(event.erase)) {
    event.erase.forEach((id: string) => shapes.delete(id));
    return true;
  }
  if (event.eraseId) {
    shapes.delete(event.eraseId);
    return true;
  }
  if (event.shape?.id) {
    shapes.set(event.shape.id, event.shape);
    return true;
  }
  if (event.updateId && event.updates) {
    const shape = shapes.get(event.updateId);
    if (shape) Object.assign(shape, event.updates);
    return true;
  }
  if (Array.isArray(event.reorder)) {
    const previous = new Map(shapes);
    shapes.clear();
    for (const id of event.reorder) {
      const shape = previous.get(id);
      if (shape) shapes.set(id, shape);
    }
    // Shapes the reorder did not mention stay on top, in their old order
    for (const [id, shape] of previous) {
      if (!shapes.has(id)) shapes.set(id, shape);
    }
    return true;
  }
  return false;
}
