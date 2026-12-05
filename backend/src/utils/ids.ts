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

/** Last 10 digits of a phone number (Indian mobile numbers are 10 digits after +91). */
export function lastTenDigits(input: string | undefined | null): string | undefined {
  const digits = (input ?? '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : undefined;
}

/** True when two numbers are the same mobile (ignores +91, spaces, dashes). */
export function sameMobile(a: string | undefined | null, b: string | undefined | null): boolean {
  const x = lastTenDigits(a);
  return !!x && x === lastTenDigits(b);
}

export function normaliseMobile(input: string): string {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  return trimmed.startsWith('+') ? `+${digits}` : digits;
}
