const LOCALE = 'en-IN';

function toDate(v?: string | Date | null): Date | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** 28 Nov 2026 */
export function formatDate(v?: string | Date | null, fallback = '—') {
  const d = toDate(v);
  return d ? d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }) : fallback;
}

/** Sat, 28 Nov */
export function formatDateShort(v?: string | Date | null, fallback = '—') {
  const d = toDate(v);
  return d ? d.toLocaleDateString(LOCALE, { weekday: 'short', day: 'numeric', month: 'short' }) : fallback;
}

/** 10:30 am */
export function formatTime(v?: string | Date | null, fallback = '—') {
  const d = toDate(v);
  return d ? d.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit' }) : fallback;
}

/** 10:30:41 am — used for transcript timestamps */
export function formatClock(v?: string | Date | null, fallback = '') {
  const d = toDate(v);
  return d ? d.toLocaleTimeString(LOCALE, { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : fallback;
}

/** 28 Nov 2026, 10:30 am */
export function formatDateTime(v?: string | Date | null, fallback = '—') {
  const d = toDate(v);
  return d ? `${formatDate(d)}, ${formatTime(d)}` : fallback;
}

/** "3 days ago" style relative time. */
export function formatRelative(v?: string | Date | null, fallback = '—') {
  const d = toDate(v);
  if (!d) return fallback;
  const diff = (d.getTime() - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
  const abs = Math.abs(diff);
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(diff / 86400), 'day');
  return formatDate(d);
}

/** YYYY-MM-DD in local time (calendar keys). */
export function dayKey(v?: string | Date | null) {
  const d = toDate(v);
  if (!d) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function monthLabel(v: string) {
  const [y, m] = v.split('-').map(Number);
  if (!y || !m) return v;
  return new Date(y, m - 1, 1).toLocaleDateString(LOCALE, { month: 'short', year: '2-digit' });
}
