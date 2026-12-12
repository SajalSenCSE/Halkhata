import { Transform } from 'class-transformer';
import { normalizeBdPhone, normalizeEmail } from '@halkhata/shared';

/** Validation patterns, applied after the transformers below have normalised the value. */
export const E164_BD = /^\+8801[3-9]\d{8}$/;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_MSG = 'phone must be a valid Bangladesh mobile number';
export const EMAIL_MSG = 'email must be a valid email address';

/** "01712-345678" → "+8801712345678"; invalid input becomes "" so the pattern check fails. */
export const ToPhone = () =>
  Transform(({ value }) => (typeof value === 'string' ? (normalizeBdPhone(value) ?? '') : value));

/** Trims and lower-cases; invalid input becomes "". */
export const ToEmail = () =>
  Transform(({ value }) => (typeof value === 'string' ? (normalizeEmail(value) ?? '') : value));

/** Trims surrounding whitespace from strings. */
export const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** Accepts 5, "5" or "0.25" and always yields a string, so quantities are parsed exactly. */
export const ToDecimalString = () =>
  Transform(({ value }) => (typeof value === 'number' ? String(value) : value));

/** "true"/"false" query strings → booleans. */
export const ToBoolean = () =>
  Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value));
