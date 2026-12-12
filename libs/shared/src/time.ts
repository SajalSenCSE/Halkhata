/**
 * Business time is Asia/Dhaka (UTC+6, no daylight saving). Timestamps are stored
 * in UTC; "today", "this month" etc. are computed with these helpers.
 */
export const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Start (inclusive) and end (exclusive) of the Dhaka calendar day containing `at`, as UTC instants. */
export function dhakaDayRange(at: Date = new Date()): { start: Date; end: Date } {
  const localMs = at.getTime() + DHAKA_OFFSET_MS;
  const startUtc = Math.floor(localMs / DAY_MS) * DAY_MS - DHAKA_OFFSET_MS;
  return { start: new Date(startUtc), end: new Date(startUtc + DAY_MS) };
}

/** "2026-12-13" for the Dhaka calendar day containing `at`. */
export function dhakaDateString(at: Date = new Date()): string {
  return new Date(at.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}
