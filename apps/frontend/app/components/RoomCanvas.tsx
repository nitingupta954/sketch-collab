"use client";

import { useEffect, useRef, useState } from "react";
import { WS_URl, HTTP_BACKEND } from "@/config";
import { useAuthStore } from "@/lib/store/authStore";
import { Canvas } from "./Canvas";
import { motion, AnimatePresence } from "framer-motion";
import { Lock, Eye, EyeOff } from "lucide-react";

const MAX_RECONNECT_DELAY_MS = 15000;

function isSameSiteWebSocket(wsUrl: string): boolean {
  try {
    const parsed = new URL(wsUrl, window.location.origin);
    return parsed.hostname === window.location.hostname;
  } catch {
    return false;
  }
}

export default function RoomCanvas({ roomId }: { roomId: string }) {
  const { isAuthenticated, isHydrated } = useAuthStore();
  const [socket, setSocket] = useState<WebSocket | null>(null);
  const [isReconnecting, setIsReconnecting] = useState(false);

  // Passcode gate & error state
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [hasAuthToken, setHasAuthToken] = useState(true);
  const [joinError, setJoinError] = useState("");
  const [passcode, setPasscode] = useState("");
  const [showPasscode, setShowPasscode] = useState(false);
  const [passcodeError, setPasscodeError] = useState("");
  const [passcodeLoading, setPasscodeLoading] = useState(false);

  // Stops the current connection for good, including any scheduled reconnect
  const disconnectRef = useRef<(() => void) | null>(null);

  /** Joins the room and keeps rejoining after a lost connection, until stopped or rejected. */
  function connectToRoom() {
    disconnectRef.current?.();

    let ws: WebSocket;
    let stopped = false;
    let lost = false;
    let attempt = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    function stop() {
      stopped = true;
      clearTimeout(retryTimer);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      setIsReconnecting(false);
      ws.close();
    }

    function open() {
      clearTimeout(retryTimer);
      lost = false;
      ws = new WebSocket(WS_URl);
      attachHandlers(ws);
    }

    function handleLost(lostSocket: WebSocket) {
      if (stopped || lost || lostSocket !== ws) return;
      lost = true;
      setIsReconnecting(true);
      ws.close();
      // Random part: keeps everyone from reconnecting at the same moment after a server restart
      const delay = Math.min(1000 * 2 ** attempt, MAX_RECONNECT_DELAY_MS) * (0.5 + Math.random() / 2);
      attempt++;
      retryTimer = setTimeout(open, delay);
    }

    // Browsers can take minutes to close a socket whose network is gone, so do not wait for that
    function handleOffline() {
      handleLost(ws);
    }

    function handleOnline() {
      if (lost && !stopped) open();
    }

    function attachHandlers(ws: WebSocket) {
      let joined = false;

      ws.onclose = (event) => {
        if (event.code === 1008 && !stopped) {
          setJoinError(event.reason || "The server refused the connection.");
          stop();
          return;
        }
        handleLost(ws);
      };

      ws.onopen = async () => {
        if (stopped || ws.readyState !== WebSocket.OPEN) return;

        const authenticated = useAuthStore.getState().isAuthenticated;
        if (!isSameSiteWebSocket(WS_URl) && authenticated) {
          try {
            const ticketRes = await fetch(`${HTTP_BACKEND}/ws-token`, {
              credentials: "include",
              cache: "no-store",
            });
            if (stopped || ws.readyState !== WebSocket.OPEN) return;
            if (ticketRes.status >= 500) throw new Error("Could not get a WebSocket ticket");
            const ticketData = ticketRes.ok ? await ticketRes.json() : null;
            if (ticketData?.token) {
              ws.send(JSON.stringify({ type: "authenticate", token: ticketData.token }));
              return;
            }
          } catch {
            // Joining without the ticket would make this user anonymous and reject their edits
            handleLost(ws);
            return;
          }
        }

        if (ws.readyState === WebSocket.OPEN && !stopped) {
          ws.send(JSON.stringify({ type: "join_room", roomId }));
        }
      };

      ws.onmessage = (event) => {
        if (stopped || lost) return;
        try {
          const data = JSON.parse(event.data);

          if (data.type === "authenticated") {
            if (!data.authenticated) {
              setJoinError(
                "WebSocket authentication failed. Please sign out and sign in again, and confirm JWT_SECRET matches on both Vercel and Render."
              );
              stop();
              return;
            }
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: "join_room", roomId }));
            }
            return;
          }

          // ✅ Server confirmed we're in — show the canvas
          if (data.type === "join_success") {
            joined = true;
            attempt = 0;
            setIsReconnecting(false);
            setJoinError("");
            setSocket(ws);
            return;
          }

          // Once inside, a rejected action must not end the session: Canvas handles it.
          if (joined && data.type === "error" && data.message !== "Room not found") return;

          // 🔒 Server rejected: room needs a passcode and we're not a collaborator
          if (
            data.type === "error" &&
            typeof data.message === "string" &&
            data.message.toLowerCase().includes("passcode")
          ) {
            setHasAuthToken(useAuthStore.getState().isAuthenticated);
            setNeedsPasscode(true);
            stop();
            return;
          }

          if (data.type === "error" && typeof data.message === "string") {
            setJoinError(data.message);
            stop();
          }
        } catch {}
      };

      ws.onerror = (err) => console.error("❌ WebSocket Error:", err);
    }

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    disconnectRef.current = stop;
    open();
  }

  useEffect(() => {
    if (!roomId || !isHydrated) return;
    connectToRoom();
    return () => {
      disconnectRef.current?.();
      setSocket(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isHydrated, isAuthenticated]);

  async function handlePasscodeSubmit() {
    if (!passcode.trim()) {
      setPasscodeError("Please enter the passcode.");
      return;
    }
    setPasscodeLoading(true);
    setPasscodeError("");
    try {
      const res = await fetch(`${HTTP_BACKEND}/rooms/${roomId}/join`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ passcode }),
      });

      const body = await res.json();

      if (!res.ok) {
        setPasscodeError(body.message || "Invalid passcode. Try again.");
        return;
      }

      // Passcode accepted — reconnect fresh as a collaborator
      setSocket(null);
      setNeedsPasscode(false);
      setPasscode("");
      connectToRoom();
    } catch {
      setPasscodeError("Something went wrong. Please try again.");
    } finally {
      setPasscodeLoading(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Passcode Gate Screen                                                */
  /* ------------------------------------------------------------------ */
  if (needsPasscode) {
    if (!hasAuthToken) {
      return (
        <div className="h-screen flex items-center justify-center bg-gradient-to-br from-gray-100 via-white to-gray-200 dark:from-slate-900 dark:via-black dark:to-slate-950">
          <div className="w-full max-w-sm mx-4 rounded-3xl bg-white shadow-2xl p-8 flex flex-col items-center gap-5 text-center">
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-500">
              <Lock size={32} />
            </div>
            <div>
              <h2 className="text-xl font-bold text-gray-900 mb-1">Sign in to join</h2>
              <p className="text-sm text-gray-500">
                This room is protected. Please sign in first, then enter the room passcode or ask the owner to invite your email.
              </p>
            </div>
            <a
              href="/signin"
              className="w-full py-3 rounded-xl bg-indigo-600 text-white font-semibold text-sm hover:bg-indigo-700 transition-all shadow-md"
            >
              Go to Sign In
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="h-screen flex items-center justify-center bg-gradient-to-br from-gray-100 via-white to-gray-200 dark:from-slate-900 dark:via-black dark:to-slate-950">
        <AnimatePresence>
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="w-full max-w-sm mx-4 rounded-3xl bg-white shadow-2xl p-8 flex flex-col items-center gap-6"
          >
            {/* Icon */}
            <div className="w-16 h-16 rounded-2xl bg-indigo-50 flex items-center justify-center text-indigo-500">
              <Lock size={32} />
            </div>

            {/* Text */}
            <div className="text-center">
              <h2 className="text-xl font-bold text-gray-900 mb-1">Room is protected</h2>
              <p className="text-sm text-gray-500">Enter the passcode shared by the room owner to join.</p>
            </div>

            {/* Input */}
            <div className="w-full">
              <div className="relative">
                <input
                  type={showPasscode ? "text" : "password"}
                  placeholder="Enter passcode..."
                  value={passcode}
                  onChange={(e) => {
                    setPasscode(e.target.value.toUpperCase());
                    setPasscodeError("");
                  }}
                  onKeyDown={(e) => e.key === "Enter" && handlePasscodeSubmit()}
                  className={`w-full px-4 py-3 pr-12 rounded-xl border text-sm font-mono tracking-widest focus:outline-none focus:ring-2 transition-all
                    ${passcodeError
                      ? "border-red-300 focus:ring-red-200 bg-red-50"
                      : "border-gray-200 focus:ring-indigo-200"
                    }`}
                  autoFocus
                  maxLength={20}
                />
                <button
                  type="button"
                  onClick={() => setShowPasscode((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  {showPasscode ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {passcodeError && (
                <p className="mt-2 text-xs text-red-500 font-medium">{passcodeError}</p>
              )}
            </div>

            {/* Submit */}
            <button
              onClick={handlePasscodeSubmit}
              disabled={passcodeLoading}
              className="w-full py-3 rounded-xl bg-indigo-600 text-white font-semibold text-sm hover:bg-indigo-700 transition-all disabled:opacity-60 shadow-md"
            >
              {passcodeLoading ? "Verifying..." : "Join Room"}
            </button>
          </motion.div>
        </AnimatePresence>
      </div>
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Connecting / Error Screen                                           */
  /* ------------------------------------------------------------------ */
  if (joinError) {
    return (
      <div className="h-screen flex items-center justify-center bg-gradient-to-br from-gray-100 via-white to-gray-200 dark:from-slate-900 dark:via-black dark:to-slate-950">
        <div className="px-6 py-5 rounded-2xl bg-white shadow-xl border border-red-100 text-center space-y-3 max-w-sm mx-4">
          <p className="text-sm font-semibold text-red-600">{joinError}</p>
          <a
            href="/room"
            className="inline-block px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition-colors"
          >
            Back to Rooms
          </a>
        </div>
      </div>
    );
  }

  if (!socket) {
    return (
      <div className="h-screen flex items-center justify-center bg-gradient-to-br from-gray-100 via-white to-gray-200 dark:from-slate-900 dark:via-black dark:to-slate-950">
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="px-6 py-4 rounded-2xl backdrop-blur-xl bg-white/40 dark:bg-slate-900/40 border border-white/20 dark:border-slate-700 shadow-xl text-gray-800 dark:text-gray-100"
        >
          Connecting to room...
        </motion.div>
      </div>
    );
  }

  return (
    <>
      <Canvas roomId={roomId} socket={socket} />
      {isReconnecting && (
        <div
          role="status"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-sm font-medium shadow-md"
        >
          Connection lost. Reconnecting… Your changes will be saved once you&apos;re back online.
        </div>
      )}
    </>
  );
}
