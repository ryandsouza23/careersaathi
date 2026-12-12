/** Money is stored in paise (integers). Everything shown to people is in rupees, Indian grouping, IST. */
const TZ = 'Asia/Kolkata';

const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = new Intl.NumberFormat('en-IN');

/** 12500000 paise → "₹1,25,000". Pass exact for invoices (always 2 decimals). */
export function rupees(paise: number | null | undefined, exact = false) {
  if (paise == null || Number.isNaN(paise)) return '—';
  const r = paise / 100;
  return exact || r % 1 !== 0 ? inr2.format(r) : inr0.format(r);
}

/** Short form for cards: ₹12.4 L, ₹1.2 Cr. */
export function rupeesShort(paise: number) {
  const r = paise / 100;
  if (Math.abs(r) >= 1e7) return `₹${(r / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  if (Math.abs(r) >= 1e5) return `₹${(r / 1e5).toFixed(2).replace(/\.?0+$/, '')} L`;
  return inr0.format(r);
}

/** "1,25,000.50" or "125000" typed by a person → paise. Returns NaN when it isn't a number. */
export function toPaise(input: string | number) {
  const s = String(input).replace(/[₹,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return NaN;
  const [whole, frac = ''] = s.split('.');
  return Number(whole) * 100 + Number((frac + '00').slice(0, 2));
}

/** Paise → the plain rupee string used in inputs ("125000" or "125000.50"). */
export function toRupeeInput(paise: number | undefined) {
  if (paise == null) return '';
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return sign + (frac ? `${whole}.${String(frac).padStart(2, '0')}` : String(whole));
}

export const number = (n: number | null | undefined) => (n == null ? '—' : num.format(n));

export function date(iso?: string | null) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
}

export function dateTime(iso?: string | null) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
}

export function time(iso?: string | null) {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
}

/** "2026-12" → "Dec 2026". */
export function month(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
}

/** Today's date in IST as yyyy-mm-dd (for date inputs). */
export function todayIst() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date());
}

/** yyyy-mm-dd typed in a date input → ISO at midnight IST. */
export function istDateToIso(d: string) {
  return new Date(`${d}T00:00:00+05:30`).toISOString();
}

/** ISO → yyyy-mm-dd in IST (for date inputs). */
export function isoToIstDate(iso?: string | null) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
}

export function daysUntil(iso?: string | null) {
  if (!iso) return null;
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

export function relative(iso?: string | null) {
  if (!iso) return 'Never';
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? '' : 's'} ago`;
  return date(iso);
}

export function initials(name?: string) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export const plural = (n: number, one: string, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;
