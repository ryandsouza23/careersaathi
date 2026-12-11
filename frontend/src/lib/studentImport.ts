import { t } from '@/strings';
import type { Student } from '@/types/student';

export interface ImportField {
  key: string;
  label: string;
  required: boolean;
  aliases: string[];
  example: string;
}

export const STUDENT_FIELDS: ImportField[] = [
  { key: 'admissionNo', label: 'Admission number', required: true, aliases: ['admission no', 'adm no', 'admission number', 'student code', 'roll', 'adm_no'], example: '0201' },
  { key: 'name', label: 'Student name', required: true, aliases: ['name', 'student name', 'full name', 'full_name'], example: 'Ananya Rao' },
  { key: 'class', label: 'Grade', required: true, aliases: ['class', 'grade', 'std', 'standard', 'cls'], example: '9' },
  { key: 'section', label: 'Section', required: true, aliases: ['section', 'sec', 'div', 'division'], example: 'B' },
  { key: 'dob', label: 'Date of birth', required: false, aliases: ['dob', 'date of birth', 'birth date', 'birthdate'], example: '14/06/2012' },
  { key: 'gender', label: 'Gender', required: false, aliases: ['gender', 'sex'], example: 'Female' },
  { key: 'guardianName', label: 'Parent / guardian name', required: false, aliases: ['guardian', 'parent', 'father name', 'mother name', 'guardian name', 'guardian_name'], example: 'Sunita Rao' },
  { key: 'guardianMobile', label: 'Parent mobile', required: true, aliases: ['mobile', 'phone', 'parent mobile', 'guardian phone', 'contact', 'guardian_phone'], example: '9876543210' },
  { key: 'guardianEmail', label: 'Parent email', required: false, aliases: ['email', 'parent email', 'guardian email', 'guardian_email'], example: 'sunita@example.com' },
];

export interface RowCheck {
  row: number;
  values: Record<string, string>;
  errors: Record<string, string>;
  action: 'add' | 'update' | 'skip' | 'error';
}

const ROMAN: Record<string, string> = { VIII: '8', IX: '9', X: '10', XI: '11', XII: '12', VII: '7', VI: '6' };

/** Turns what schools type ("X", "Class 10", "10th") into "10". */
export function normaliseGrade(v: string) {
  const s = v.trim().toUpperCase().replace(/^(CLASS|GRADE|STD\.?)\s*/, '').replace(/(TH|ST|ND|RD)$/, '');
  return ROMAN[s] ?? s.replace(/^0+/, '');
}

/** DD/MM/YYYY, DD-MM-YYYY or YYYY-MM-DD → YYYY-MM-DD, or null if not a real date. */
export function normaliseDob(v: string): string | null {
  const s = v.trim();
  let y: number, m: number, d: number;
  let mt = s.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  if (mt) [d, m, y] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  else if ((mt = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/))) [y, m, d] = [Number(mt[1]), Number(mt[2]), Number(mt[3])];
  else return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (y < 1995 || y > 2022) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function normaliseMobile(v: string) {
  const digits = v.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/**
 * Checks every row: missing fields, duplicates in the file, invalid phone/email/date, unknown class.
 * Rows that match an existing admission number become updates; identical rows are skipped.
 */
export function checkStudentRows(rows: Record<string, string>[], existing: Student[], classIds: Set<string>): RowCheck[] {
  const seen = new Map<string, number>();
  return rows.map((raw, i) => {
    const row = i + 2; // header is row 1 in the spreadsheet
    const v = { ...raw };
    const errors: Record<string, string> = {};
    STUDENT_FIELDS.forEach((f) => {
      if (f.required && !String(v[f.key] ?? '').trim()) errors[f.key] = t.errors.required(f.label);
    });
    if (v.admissionNo) {
      v.admissionNo = v.admissionNo.replace(/\D/g, '').padStart(4, '0');
      if (seen.has(v.admissionNo)) errors.admissionNo = t.errors.duplicateInFile(v.admissionNo, seen.get(v.admissionNo)!);
      else seen.set(v.admissionNo, row);
    }
    if (v.class) v.class = normaliseGrade(v.class);
    if (v.section) v.section = v.section.trim().toUpperCase();
    if (v.class && v.section && !classIds.has(`${v.class}-${v.section}`)) errors.section = t.errors.unknownClass(`${v.class}-${v.section}`);
    if (v.dob) {
      const d = normaliseDob(v.dob);
      if (d) v.dob = d;
      else errors.dob = t.errors.dob(v.dob);
    }
    if (v.guardianMobile) {
      const m = normaliseMobile(v.guardianMobile);
      if (m) v.guardianMobile = m;
      else errors.guardianMobile = t.errors.phone(v.guardianMobile);
    }
    if (v.guardianEmail && !/^\S+@\S+\.\S+$/.test(v.guardianEmail)) errors.guardianEmail = t.errors.email(v.guardianEmail);
    if (v.gender) {
      const g = v.gender.trim().toLowerCase();
      v.gender = g.startsWith('f') ? 'female' : g.startsWith('m') ? 'male' : 'other';
    }
    const match = existing.find((s) => s.studentCode === v.admissionNo);
    let action: RowCheck['action'] = 'add';
    if (Object.keys(errors).length) action = 'error';
    else if (match) {
      const same = match.name === v.name && match.class === v.class && match.section === v.section;
      action = same ? 'skip' : 'update';
    }
    return { row, values: v, errors, action };
  });
}
