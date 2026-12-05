/** Helpers for institution-scoped student IDs. IDs are strings: never coerce them to numbers. */

export const INSTITUTION_CODE_PATTERN = /^\d{1,10}$/;
export const STUDENT_CODE_PATTERN = /^\d{1,10}$/;

export function buildStudentId(institutionCode: string, studentCode: string): string {
  return `${institutionCode}${studentCode}`;
}

/** "+919876543210" -> "+91 ••••• ••210". Never returns more than the last three digits. */
export function maskMobile(mobile: string | undefined | null): string | undefined {
  if (!mobile) return undefined;
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return '•••';
  const last = digits.slice(-3);
  const cc = mobile.trim().startsWith('+') && digits.length > 10 ? `+${digits.slice(0, digits.length - 10)} ` : '';
  return `${cc}••••• ••${last}`;
}

export function normaliseMobile(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}
