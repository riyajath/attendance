import { describe, expect, it } from 'vitest';
import {
  deriveClientDigest,
  hashServerDigest,
  hmacSha256Hex,
  randomHex,
  timingSafeEqualStr,
} from '../../shared/crypto';

describe('crypto helpers (CR-013)', () => {
  it('produces deterministic PBKDF2-SHA256 client digests and salted server hashes', async () => {
    const salt = '0123456789abcdef0123456789abcdef';
    const serverSalt = 'fedcba9876543210fedcba9876543210';
    // Use lower iteration count in unit test for speed; server/CLI enforce 600,000 rounds
    const d1 = await deriveClientDigest('Passw0rd!', salt, 10_000);
    const d2 = await deriveClientDigest('Passw0rd!', salt, 10_000);
    const dWrong = await deriveClientDigest('WrongPass!', salt, 10_000);

    expect(d1).toBe(d2);
    expect(d1).not.toBe(dWrong);

    const h1 = await hashServerDigest(serverSalt, d1);
    const h2 = await hashServerDigest(serverSalt, d2);
    expect(timingSafeEqualStr(h1, h2)).toBe(true);
    expect(timingSafeEqualStr(h1, await hashServerDigest(serverSalt, dWrong))).toBe(false);
  });

  it('produces deterministic HMAC decoy salts and random hex strings', async () => {
    const a = await hmacSha256Hex('secret', 'decoy:alice');
    const b = await hmacSha256Hex('secret', 'decoy:alice');
    const c = await hmacSha256Hex('secret', 'decoy:bob');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(randomHex(16)).toMatch(/^[0-9a-f]{32}$/);
  });
});
