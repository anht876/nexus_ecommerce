import { useCallback, useEffect, useRef, useState } from "react";
import { getStoredSession } from "../store/authStorage";
import { getRealtimeUrl } from "../utils/realtimeUrl";
import type {
  RealtimeFrame,
  RealtimeStatus,
  RealtimeEventFrame,
} from "../types/realtimeType";

type UseRealtimeOptions = {
  enabled: boolean;
  onEvent?: (event: RealtimeEventFrame["event"]) => void;
};

const AUTH_TIMEOUT = 5_000;
const HEARTBEAT_INTERVAL = 25_000;
const RECONNECT_DELAYS = [1_000, 2_000, 5_000, 10_000, 30_000];

export function useRealtime({ enabled, onEvent }: UseRealtimeOptions) {
  const [status, setStatus] = useState<RealtimeStatus>("idle");
  const socketRef = useRef<WebSocket | null>(null);
  const timersRef = useRef<number[]>([]);
  const reconnectAttempt = useRef(0);
  const stoppedRef = useRef(false);
  const connectionGeneration = useRef(0);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((timer) => {
      window.clearTimeout(timer);
      window.clearInterval(timer);
    });
    timersRef.current = [];
  }, []);

  const stop = useCallback(() => {
    stoppedRef.current = true;
    connectionGeneration.current += 1;
    clearTimers();
    const socket = socketRef.current;
    socketRef.current = null;
    socket?.close(1000, "Client stopped");
    setStatus("disconnected");
  }, [clearTimers]);

  useEffect(() => {
    if (!enabled) {
      stop();
      return;
    }

    stoppedRef.current = false;
    reconnectAttempt.current = 0;

    const connect = () => {
      if (stoppedRef.current || socketRef.current) return;
      const generation = connectionGeneration.current;
      const accessToken = getStoredSession()?.accessToken;
      if (!accessToken) {
        setStatus("idle");
        return;
      }

      setStatus(reconnectAttempt.current ? "reconnecting" : "connecting");
      const socket = new WebSocket(getRealtimeUrl());
      socketRef.current = socket;
      let authenticated = false;
      let lastPongAt = Date.now();
      let authTimer: number | undefined;
      let heartbeat: number | undefined;

      const scheduleReconnect = () => {
        socketRef.current = null;
        clearTimers();
        if (stoppedRef.current || generation !== connectionGeneration.current)
          return;
        setStatus("reconnecting");
        const delay =
          RECONNECT_DELAYS[
            Math.min(reconnectAttempt.current, RECONNECT_DELAYS.length - 1)
          ];
        reconnectAttempt.current += 1;
        const timer = window.setTimeout(connect, delay);
        timersRef.current.push(timer);
      };

      socket.addEventListener("open", () => {
        if (socket.readyState !== WebSocket.OPEN) return;
        socket.send(JSON.stringify({ type: "auth", accessToken }));
        authTimer = window.setTimeout(() => {
          if (!authenticated && socket.readyState === WebSocket.OPEN) {
            socket.close(1000, "Authentication timeout");
          }
        }, AUTH_TIMEOUT);
        timersRef.current.push(authTimer);
      });

      socket.addEventListener("message", (message) => {
        let frame: RealtimeFrame;
        try {
          frame = JSON.parse(String(message.data)) as RealtimeFrame;
        } catch {
          return;
        }
        if (frame.type === "ready") {
          authenticated = true;
          if (authTimer !== undefined) window.clearTimeout(authTimer);
          reconnectAttempt.current = 0;
          lastPongAt = Date.now();
          setStatus("connected");
          heartbeat = window.setInterval(() => {
            if (socket.readyState !== WebSocket.OPEN) return;
            if (Date.now() - lastPongAt > HEARTBEAT_INTERVAL * 2) {
              socket.close(1000, "Heartbeat timeout");
              return;
            }
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "ping" }));
            }
          }, HEARTBEAT_INTERVAL);
          timersRef.current.push(heartbeat);
          return;
        }
        if (frame.type === "pong") {
          lastPongAt = Date.now();
          return;
        }
        if (frame.type === "event") onEventRef.current?.(frame.event);
        if (frame.type === "error" && !authenticated) {
          setStatus("error");
          socket.close(1000, "Authentication failed");
        }
      });

      socket.addEventListener("error", () => {
        if (!authenticated) setStatus("error");
      });
      socket.addEventListener("close", () => {
        if (authTimer !== undefined) window.clearTimeout(authTimer);
        if (heartbeat !== undefined) window.clearInterval(heartbeat);
        if (socketRef.current !== socket) return;
        scheduleReconnect();
      });
    };

    connect();
    return stop;
  }, [clearTimers, enabled, stop]);

  return { status, stop };
}
