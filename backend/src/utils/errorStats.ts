/** Counts of server errors (5xx) for the platform health page. Counts only: no request details. */
const hits: number[] = [];

export function recordServerError() {
  hits.push(Date.now());
  const cutoff = Date.now() - 86_400_000;
  while (hits.length && hits[0]! < cutoff) hits.shift();
}

export function errorStats(now = Date.now()) {
  const byHour = Array.from({ length: 24 }, (_, i) => {
    const start = now - (24 - i) * 3_600_000;
    const end = start + 3_600_000;
    const d = new Date(end + 5.5 * 3_600_000);
    return { hour: `${String(d.getUTCHours()).padStart(2, '0')}:00`, count: hits.filter((t) => t >= start && t < end).length };
  });
  return { lastHour: hits.filter((t) => t > now - 3_600_000).length, last24h: hits.filter((t) => t > now - 86_400_000).length, byHour };
}
