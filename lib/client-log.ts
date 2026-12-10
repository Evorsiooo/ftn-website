// Reports an error an admin page caught in the browser to Admin > Logs. At most 5 a minute per tab, each message once a minute.
const sent = new Map<string, number>();
let windowStart = 0;
let inWindow = 0;

export function reportClientError(area: "studio" | "library" | "client", message: string, detail?: string) {
  try {
    const now = Date.now();
    if (now - windowStart > 60_000) {
      windowStart = now;
      inWindow = 0;
    }
    const key = `${area}|${message}`;
    if (inWindow >= 5 || now - (sent.get(key) ?? 0) < 60_000) return;
    sent.set(key, now);
    inWindow++;
    void fetch("/api/admin/logs/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ area, message, detail }), keepalive: true }).catch(() => {});
  } catch {}
}
