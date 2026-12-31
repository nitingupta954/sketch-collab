import { HTTP_BACKEND } from "@/config";
import axios from "axios";
import { applyDrawEvent, type StoredShape } from "@repo/backend-common/history";

export async function getExistingShapes(roomId: string) {
    const res = await axios.get(`${HTTP_BACKEND}/chats/${roomId}`);
    const shapes = new Map<string, StoredShape>();
    for (const { message } of res.data.messages) {
        applyDrawEvent(shapes, message);
    }
    return Array.from(shapes.values());
}
