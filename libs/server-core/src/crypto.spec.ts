import { randomBytes } from 'node:crypto';
import { FieldCipher, hashPassword, verifyPassword } from './crypto';

describe('crypto', () => {
  it('hashes and verifies passwords with argon2id', async () => {
    const hash = await hashPassword('secret-pass-1');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword('secret-pass-1', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });

  it('encrypts fields so the same value never produces the same ciphertext', () => {
    const cipher = new FieldCipher(randomBytes(32).toString('base64'));
    const a = cipher.encrypt('1234567890');
    const b = cipher.encrypt('1234567890');
    expect(a).not.toBe(b);
    expect(a).not.toContain('1234567890');
    expect(cipher.decrypt(a)).toBe('1234567890');
  });

  it('detects tampered ciphertext', () => {
    const cipher = new FieldCipher(randomBytes(32).toString('base64'));
    const parts = cipher.encrypt('1234567890').split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => cipher.decrypt(parts.join('.'))).toThrow();
  });
});
