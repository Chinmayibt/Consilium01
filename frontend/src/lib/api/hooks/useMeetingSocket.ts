import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { getWsUrl } from "../client";
import type { TranscriptLine } from "../../types";
import { mapTranscriptChunk } from "../mappers";

export function useMeetingSocket(meetingId: string, enabled: boolean) {
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const retries = useRef(0);
  const qc = useQueryClient();

  useEffect(() => {
    if (!enabled || !meetingId) return;

    let cancelled = false;

    const connect = () => {
      const ws = new WebSocket(getWsUrl(meetingId));
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setConnected(true);
        retries.current = 0;
      };

      ws.onmessage = (ev) => {
        try {
          const data = JSON.parse(ev.data);
          if (data.type === "transcript_chunk" && data.chunk) {
            setLines((prev) => [...prev, mapTranscriptChunk(data.chunk, prev.length)]);
            qc.invalidateQueries({ queryKey: ["transcript", meetingId] });
            qc.invalidateQueries({ queryKey: ["meeting", meetingId] });
          } else if (data.type === "transcript" && data.text) {
            setLines((prev) => [
              ...prev,
              { speaker: String(data.speaker ?? "Speaker"), text: String(data.text), t: prev.length * 2 },
            ]);
          } else if (data.type === "meeting_status") {
            qc.invalidateQueries({ queryKey: ["meeting", meetingId] });
          } else if (data.type === "attendance_update") {
            qc.invalidateQueries({ queryKey: ["meeting", meetingId] });
          }
        } catch {}
      };

      ws.onclose = () => {
        setConnected(false);
        if (!cancelled && retries.current < 5) {
          const delay = Math.min(1000 * 2 ** retries.current, 30000);
          retries.current += 1;
          setTimeout(connect, delay);
        }
      };
    };

    connect();
    return () => {
      cancelled = true;
      wsRef.current?.close();
    };
  }, [meetingId, enabled, qc]);

  return { lines, connected, setLines };
}
