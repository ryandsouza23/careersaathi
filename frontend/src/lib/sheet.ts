/**
 * Read and write Excel/CSV in the browser (SheetJS, loaded only when needed).
 * Files never leave the browser until the user confirms the import.
 */
export interface ParsedSheet {
  fileName: string;
  headers: string[];
  rows: Record<string, string>[];
}

export const MAX_FILE_MB = 5;

export async function readSheet(file: File): Promise<ParsedSheet> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`"${file.name}" is bigger than ${MAX_FILE_MB} MB. Split it into smaller files.`);
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error(`"${file.name}" isn't an Excel or CSV file. Save it as .xlsx or .csv and try again.`);
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, raw: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  if (!ws) throw new Error(`"${file.name}" has no sheets.`);
  const matrix = XLSX.utils.sheet_to_json<(string | number)[]>(ws, { header: 1, blankrows: false, defval: '', raw: false });
  // Skip title rows above the real header (some school exports have a heading row).
  const headerIdx = matrix.findIndex((r) => r.filter((c) => String(c).trim()).length >= 2);
  if (headerIdx < 0) throw new Error(`"${file.name}" looks empty. Check that the first sheet has a header row and data.`);
  const headers = matrix[headerIdx].map((h, i) => String(h).trim() || `Column ${i + 1}`);
  const rows = matrix
    .slice(headerIdx + 1)
    .filter((r) => r.some((c) => String(c).trim()))
    .map((r) => Object.fromEntries(headers.map((h, i) => [h, String(r[i] ?? '').trim()])));
  if (!rows.length) throw new Error(`"${file.name}" has a header row but no students under it.`);
  return { fileName: file.name, headers, rows };
}

export async function downloadWorkbook(fileName: string, sheets: { name: string; rows: (string | number | null)[][] }[]) {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  sheets.forEach((s) => {
    const ws = XLSX.utils.aoa_to_sheet(s.rows);
    ws['!cols'] = (s.rows[0] ?? []).map(() => ({ wch: 18 }));
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31));
  });
  XLSX.writeFile(wb, fileName);
}

/** Guess which file column matches a field, from common header names. */
export function guessColumn(headers: string[], aliases: string[]) {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const wanted = aliases.map(norm);
  return headers.find((h) => wanted.includes(norm(h))) ?? headers.find((h) => wanted.some((w) => norm(h).includes(w))) ?? '';
}
