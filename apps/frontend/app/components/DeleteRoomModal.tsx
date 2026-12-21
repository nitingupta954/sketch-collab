"use client";

import React, { useEffect, useId, useRef } from "react";
import { Trash2, X } from "lucide-react";

export interface DeletableRoom {
  id: string;
  name?: string;
  slug?: string;
}

interface DeleteRoomModalProps {
  room: DeletableRoom | null;
  isDeleting: boolean;
  onClose: () => void;
  onConfirm: (roomId: string) => void;
}

/** Accessible native modal dialog confirming permanent deletion of a room. */
export function DeleteRoomModal({
  room,
  isDeleting,
  onClose,
  onConfirm,
}: DeleteRoomModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (room && !dialog.open) {
      dialog.showModal();
      cancelButtonRef.current?.focus();
    } else if (!room && dialog.open) {
      dialog.close();
    }
  }, [room]);

  // Progressive-enhancement light-dismiss fallback for browsers lacking closedBy (e.g. Safari)
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const handlePointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const handlePointerUp = (e: PointerEvent) => {
      if (!isDeleting && pressedOutside && isOutside(e) && dialog.open) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener("pointerdown", handlePointerDown);
    dialog.addEventListener("pointerup", handlePointerUp);
    return () => {
      dialog.removeEventListener("pointerdown", handlePointerDown);
      dialog.removeEventListener("pointerup", handlePointerUp);
    };
  }, [isDeleting]);

  const roomLabel = room?.name || room?.slug || "this room";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: isDeleting ? "none" : "any" } as Record<string, string>)}
      onCancel={(e) => {
        if (isDeleting) {
          e.preventDefault();
        }
      }}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        if (!isDeleting) {
          onClose();
        }
      }}
      className="p-0 m-auto w-[calc(100%-2rem)] max-w-[420px] bg-white rounded-3xl shadow-2xl border border-gray-100 text-left"
    >
      <div className="p-6 relative">
        <button
          type="button"
          onClick={() => {
            if (!isDeleting) dialogRef.current?.close();
          }}
          disabled={isDeleting}
          aria-label="Close delete room dialog"
          className="absolute right-4 top-4 w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center text-gray-500 hover:bg-gray-50 transition-colors disabled:opacity-50"
        >
          <X size={16} />
        </button>

        <div className="flex flex-col items-center text-center">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mb-4">
            <Trash2 size={22} />
          </div>

          <h1 id={titleId} className="text-xl font-bold text-gray-900 mb-2">
            Delete &ldquo;{roomLabel}&rdquo;?
          </h1>

          <p className="text-sm text-gray-500 mb-6">
            This will permanently delete the room, all drawings, and collaborator
            access. This action cannot be undone.
          </p>

          <div className="flex gap-3 w-full">
            <button
              ref={cancelButtonRef}
              type="button"
              autoFocus
              disabled={isDeleting}
              onClick={() => dialogRef.current?.close()}
              className="flex-1 px-4 py-3 rounded-xl border border-gray-200 text-gray-700 font-semibold hover:bg-gray-50 transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isDeleting || !room}
              onClick={() => room && onConfirm(room.id)}
              className="flex-1 px-4 py-3 rounded-xl bg-red-500 text-white font-semibold hover:bg-red-600 transition-colors shadow-sm disabled:opacity-60"
            >
              {isDeleting ? "Deleting..." : "Delete Room"}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
