import { dhakaDateString, dhakaDayRange } from './time';

describe('Dhaka time', () => {
  it('uses the Dhaka calendar day, not the UTC day', () => {
    // 2026-12-12 20:30 UTC is already 02:30 on 13 December in Dhaka.
    const at = new Date('2026-12-12T20:30:00Z');
    expect(dhakaDateString(at)).toBe('2026-12-13');
    const { start, end } = dhakaDayRange(at);
    expect(start.toISOString()).toBe('2026-12-12T18:00:00.000Z'); // 00:00 Dhaka
    expect(end.toISOString()).toBe('2026-12-13T18:00:00.000Z');
  });
});
