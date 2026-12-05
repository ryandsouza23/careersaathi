export function initials(name?: string) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

export function firstName(name?: string) {
  return name?.trim().split(/\s+/)[0] ?? '';
}

/** "1230024" → "123-0024" for readability (display only; IDs stay as given). */
export function formatStudentId(id?: string, institutionCode?: string) {
  if (!id) return '—';
  if (institutionCode && id.startsWith(institutionCode) && id.length > institutionCode.length)
    return `${institutionCode}-${id.slice(institutionCode.length)}`;
  return id;
}

export function percent(marks?: number, max?: number) {
  if (marks == null) return null;
  return max ? Math.round((marks / max) * 100) : marks;
}
