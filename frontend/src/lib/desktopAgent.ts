const DAEMON_BASE =
  import.meta.env.VITE_DAEMON_URL ?? "http://127.0.0.1:9477";

const WS_BASE =
  import.meta.env.VITE_WS_URL ??
  `ws://${typeof window !== "undefined" ? window.location.hostname : "localhost"}:8000`;

export interface DaemonHealth {
  ok: boolean;
  active: boolean;
  meetingId: string | null;
}

export async function checkDaemonHealth(): Promise<DaemonHealth | null> {
  try {
    const res = await fetch(`${DAEMON_BASE}/health`, { signal: AbortSignal.timeout(2000) });
    if (!res.ok) return null;
    return (await res.json()) as DaemonHealth;
  } catch {
    return null;
  }
}

export async function startDesktopAgent(meetingId: string, token: string): Promise<boolean> {
  try {
    const res = await fetch(`${DAEMON_BASE}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ meetingId, token, wsUrl: WS_BASE }),
      signal: AbortSignal.timeout(15000),
    });
    const data = (await res.json()) as { ok?: boolean };
    return res.ok && !!data.ok;
  } catch {
    return false;
  }
}

export async function stopDesktopAgent(): Promise<void> {
  try {
    await fetch(`${DAEMON_BASE}/stop`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    // Daemon may already be stopped
  }
}

export const DAEMON_START_CMD = "python -m desktop.daemon";
