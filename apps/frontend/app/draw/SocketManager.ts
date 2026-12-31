import { Shape } from "./types";
import { genId } from "./utils";

export interface SocketCallbacks {
  getShapes: () => Shape[];
  setShapes: (shapes: Shape[]) => void;
  getSelectedShapes: () => Shape[];
  setSelectedShapes: (shapes: Shape[]) => void;
  redraw: () => void;
}

export class SocketManager {
  private socket: WebSocket | null = null;
  private roomId: string;
  private callbacks: SocketCallbacks;
  /** Edits the server has not echoed back yet, oldest first. Resent after a reconnect. */
  private pending: string[] = [];
  /** Edits received while the board is being loaded; null when no load is running. */
  private receivedDuringLoad: string[] | null = null;

  constructor(roomId: string, callbacks: SocketCallbacks) {
    this.roomId = roomId;
    this.callbacks = callbacks;
  }

  /** Switches to a socket that has already joined the room and sends it everything unsaved. */
  setSocket(socket: WebSocket) {
    this.socket?.removeEventListener("message", this.socketMessageHandler);
    this.socket = socket;
    socket.addEventListener("message", this.socketMessageHandler);
    this.pending.forEach((message) => this.transmit(message));
  }

  destroy() {
    this.socket?.removeEventListener("message", this.socketMessageHandler);
  }

  beginLoad() {
    this.receivedDuringLoad = [];
  }

  /** Puts edits the loaded board may not contain yet back on top of it. */
  finishLoad() {
    const received = this.receivedDuringLoad ?? [];
    this.receivedDuringLoad = null;
    [...received, ...this.pending].forEach((message) => this.applyEvent(message));
  }

  private socketMessageHandler = (event: MessageEvent) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch (error) {
      console.error("Error parsing WebSocket message:", error);
      return;
    }

    if (data.type === "error") {
      // The server answers in order, so a rejected edit is always the oldest pending one.
      // Drop it, or it would be sent again on every reconnect.
      if (data.message !== "Only the room owner can change permissions") this.pending.shift();
      return;
    }
    if (data.type !== "chat" || data.roomId !== this.roomId) return;

    const index = this.pending.indexOf(data.message);
    if (index !== -1) this.pending.splice(index, 1);

    this.receivedDuringLoad?.push(data.message);
    this.applyEvent(data.message);
  };

  private applyEvent(message: string) {
    try {
      const payload = JSON.parse(message);
      let existingShapes = this.callbacks.getShapes();
      let selectedShapes = this.callbacks.getSelectedShapes();
      let needsRedraw = false;

      if (payload.shape) {
        const shape: Shape = payload.shape;
        if (!shape.id) shape.id = genId();
        const existingIndex = existingShapes.findIndex((s) => s.id === shape.id);
        
        if (existingIndex !== -1) {
          existingShapes[existingIndex] = shape;
          const selIndex = selectedShapes.findIndex((s) => s.id === shape.id);
          if (selIndex !== -1) selectedShapes[selIndex] = shape;
        } else {
          existingShapes.push(shape);
        }
        needsRedraw = true;
      } else if (payload.updateId && payload.updates) {
        const existingIndex = existingShapes.findIndex((s) => s.id === payload.updateId);
        if (existingIndex !== -1) {
          Object.assign(existingShapes[existingIndex], payload.updates);
          const selIndex = selectedShapes.findIndex((s) => s.id === payload.updateId);
          if (selIndex !== -1) {
            Object.assign(selectedShapes[selIndex], payload.updates);
          }
          needsRedraw = true;
        }
      } else if (payload.reorder) {
        const order = payload.reorder as string[];
        const shapeMap = new Map(existingShapes.map((s) => [s.id, s]));
        const newOrder = order
          .map((id) => shapeMap.get(id))
          .filter((s) => s !== undefined) as Shape[];
        if (newOrder.length === existingShapes.length) {
          this.callbacks.setShapes(newOrder);
          needsRedraw = true;
        }
      } else if (payload.eraseId) {
        this.callbacks.setShapes(existingShapes.filter((s) => s.id !== payload.eraseId));
        this.callbacks.setSelectedShapes(selectedShapes.filter((s) => s.id !== payload.eraseId));
        needsRedraw = true;
      }

      if (needsRedraw) {
        this.callbacks.redraw();
      }
    } catch (error) {
      console.error("Error parsing WebSocket message:", error);
    }
  }

  private send(event: object) {
    const message = JSON.stringify(event);
    this.pending.push(message);
    this.transmit(message);
  }

  private transmit(message: string) {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    this.socket.send(JSON.stringify({ type: "chat", message, roomId: this.roomId }));
  }

  sendShape(shape: Shape) {
    this.send({ shape });
  }

  sendUpdate(id: string, updates: Partial<Shape>) {
    this.send({ updateId: id, updates });
  }

  sendErase(id: string) {
    this.send({ eraseId: id });
  }

  sendReorder(order: string[]) {
    this.send({ reorder: order });
  }
}
