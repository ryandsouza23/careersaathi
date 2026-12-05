/** Small time-zone helpers built on Intl (no extra dependency). */

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
}

export function localParts(date: Date, timeZone: string): LocalParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday),
  };
}

/** The UTC instant for a wall-clock date and time in `timeZone` (e.g. 2026-12-09 17:00 in Asia/Kolkata). */
export function zonedToUtc(date: string, time: string, timeZone: string): Date | null {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const t = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!d || !t) return null;
  const [y, mo, da, h, mi] = [Number(d[1]), Number(d[2]), Number(d[3]), Number(t[1]), Number(t[2])];
  if (mo < 1 || mo > 12 || da < 1 || da > 31 || h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, da, h, mi);
  // Offset of the zone at that moment, then correct once (handles DST zones too).
  const offset = (ms: number) => {
    const p = localParts(new Date(ms), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms;
  };
  let utc = guess - offset(guess);
  utc = guess - offset(utc);
  const check = localParts(new Date(utc), timeZone);
  if (check.year !== y || check.month !== mo || check.day !== da) return null; // e.g. 31 February
  return new Date(utc);
}

/** "Tuesday 9 December at 5:00 pm" in the zone. */
export function spokenDateTime(date: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(date);
  const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true })
    .format(date)
    .replace(/\s?([ap])\.?m\.?/i, (_m, x) => ` ${x.toLowerCase()}m`);
  return `${day} at ${time}`;
}

/** "Friday, 5 December 2026, 7:10 pm" for the agent's sense of "now". */
export function spokenNow(now: Date, timeZone: string): string {
  const day = new Intl.DateTimeFormat('en-IN', { timeZone, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  const time = new Intl.DateTimeFormat('en-IN', { timeZone, hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
  const iso = localParts(now, timeZone);
  const ymd = `${iso.year}-${String(iso.month).padStart(2, '0')}-${String(iso.day).padStart(2, '0')}`;
  return `${day} (${ymd}), ${time}`;
}
