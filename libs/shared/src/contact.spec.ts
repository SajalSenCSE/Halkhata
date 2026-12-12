import { maskEmail, maskPhone, normalizeBdPhone, normalizeEmail } from './contact';

describe('contact', () => {
  it.each([
    ['01712345678', '+8801712345678'],
    ['+8801712345678', '+8801712345678'],
    ['8801712345678', '+8801712345678'],
    ['01712-345678', '+8801712345678'],
    ['017 1234 5678', '+8801712345678'],
  ])('normalizes %s', (input, expected) => {
    expect(normalizeBdPhone(input)).toBe(expected);
  });

  it.each(['0171234567', '01212345678', '12345', ''])('rejects %s', (input) => {
    expect(normalizeBdPhone(input)).toBeNull();
  });

  it('masks phone numbers and emails for logs', () => {
    expect(maskPhone('+8801712345678')).toBe('01712****78');
    expect(maskEmail('sohag@example.com')).toBe('so***@example.com');
  });

  it('normalizes emails', () => {
    expect(normalizeEmail('  Sohag@Example.COM ')).toBe('sohag@example.com');
    expect(normalizeEmail('not-an-email')).toBeNull();
  });
});
