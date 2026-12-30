import { createPublicKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { OWN_PASS_ACTORS } from '../own-pass.constants';
import { OwnPassActor } from '../own-pass.types';
import { OWN_PASS_PUBLIC_KEYS } from '../public-keys';

const listed = Object.entries(OWN_PASS_PUBLIC_KEYS).flatMap(([actor, keys]) =>
  keys.map((key) => ({ actor, ...key })),
);

describe('the listed public keys', () => {
  it('trusts the signers on the owner machine and the server, or every pass is refused', () => {
    expect(Object.keys(OWN_PASS_PUBLIC_KEYS)).toEqual(
      expect.arrayContaining([
        OwnPassActor.Owner,
        OwnPassActor.Claude,
        OwnPassActor.ClawaiAgent,
        OwnPassActor.Codex,
        OwnPassActor.Deploy,
      ]),
    );
  });

  it.each(listed)('$actor: a readable Ed25519 public half with an end date', (entry) => {
    expect(OWN_PASS_ACTORS).toContain(entry.actor);
    // createPublicKey also accepts a private key, so the header is checked first.
    expect(entry.publicKey.startsWith('-----BEGIN PUBLIC KEY-----\n')).toBe(true);
    expect(entry.publicKey).not.toContain('PRIVATE');
    expect(createPublicKey(entry.publicKey).asymmetricKeyType).toBe('ed25519');
    expect(entry.validUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('never lets one key speak for two actors', () => {
    expect(new Set(listed.map((entry) => entry.publicKey)).size).toBe(listed.length);
  });
});
