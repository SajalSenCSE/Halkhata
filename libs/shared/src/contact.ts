/**
 * Phone and email normalisation. Every phone number is stored in E.164
 * form (+8801XXXXXXXXX) so the same customer is found however it was typed.
 */

/** Bangladesh mobile operator prefixes: 013–019. */
const BD_MOBILE = /^1[3-9]\d{8}$/;

/**
 * Accepts 01712345678, +8801712345678, 8801712345678, 01712-345678, "017 1234 5678".
 * Returns "+8801712345678", or null if it is not a valid Bangladesh mobile number.
 */
export function normalizeBdPhone(input: string): string | null {
  const digits = input.replace(/[\s\-()]/g, '').replace(/^\+/, '');
  let national: string;
  if (digits.startsWith('880')) {
    national = digits.slice(3);
  } else if (digits.startsWith('0')) {
    national = digits.slice(1);
  } else {
    national = digits;
  }
  return BD_MOBILE.test(national) ? `+880${national}` : null;
}

/** "+8801712345678" → "01712****78". Use this in logs and anywhere a full number isn't needed. */
export function maskPhone(e164: string): string {
  const local = e164.startsWith('+880') ? `0${e164.slice(4)}` : e164;
  if (local.length < 7) return '****';
  return `${local.slice(0, 5)}****${local.slice(-2)}`;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trims and lower-cases; returns null if it doesn't look like an email address. */
export function normalizeEmail(input: string): string | null {
  const email = input.trim().toLowerCase();
  return EMAIL.test(email) && email.length <= 254 ? email : null;
}

/** "sohag@example.com" → "so***@example.com". */
export function maskEmail(email: string): string {
  const [user, domain] = email.split('@');
  if (!domain) return '***';
  return `${user.slice(0, 2)}***@${domain}`;
}
