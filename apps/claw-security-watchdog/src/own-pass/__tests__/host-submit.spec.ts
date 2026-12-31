import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { acceptHostPass } from '../host-submit';
import { ownWorkLabel } from '../own-pass-label';
import type { AcceptedPassStore, StoredPass } from '../own-pass-store.types';
import { OwnPassActor, OwnPassRejectionReason, OwnPassScope } from '../own-pass.types';
import { event } from './own-pass-label.spec';

const NOW = Date.UTC(2027, 0, 1, 10, 0, 0);
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const stranger = generateKeyPairSync('ed25519').privateKey;
const trusted = [
  {
    publicKey: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
    validUntil: '2027-03-01',
  },
];
// The same key under two names, to prove the actor is checked and not only the signature.
const publicKeys = { [OwnPassActor.Deploy]: trusted, [OwnPassActor.Claude]: trusted };

function token(
  overrides: { actor?: OwnPassActor; scopes?: OwnPassScope[]; signer?: typeof privateKey } = {},
): string {
  const body = Buffer.from(
    JSON.stringify({
      v: 1,
      actor: overrides.actor ?? OwnPassActor.Deploy,
      scopes: overrides.scopes ?? [OwnPassScope.Container, OwnPassScope.Database],
      issuedAt: NOW,
      expiresAt: NOW + 3_600_000,
      nonce: randomBytes(18).toString('base64url'),
    }),
  ).toString('base64url');
  const signature = sign(null, Buffer.from(body), overrides.signer ?? privateKey);
  return `${body}.${signature.toString('base64url')}`;
}

function memoryStore(): AcceptedPassStore & { saved: StoredPass[] } {
  const saved: StoredPass[] = [];
  return {
    saved,
    isNonceUsed: async () => false,
    insert: async (pass) => {
      if (saved.some((other) => other.nonce === pass.nonce)) {
        throw Object.assign(new Error('duplicate'), { code: 11_000 });
      }
      saved.push(pass);
    },
    activeAt: async () => saved,
    recentNonces: async () => [],
  };
}

const submit = (text: string, store: AcceptedPassStore) =>
  acceptHostPass({ token: text, publicKeys, nowMs: NOW + 1_000, store });

describe('acceptHostPass', () => {
  it('accepts a deploy pass and records no real address', async () => {
    const store = memoryStore();
    expect((await submit(token(), store)).ok).toBe(true);
    expect(store.saved[0]?.fromAddress).toBe('::');
  });

  it('rejects a forged pass and stores nothing', async () => {
    const store = memoryStore();
    expect(await submit(token({ signer: stranger }), store)).toEqual({
      ok: false,
      reason: OwnPassRejectionReason.BadSignature,
    });
    expect(store.saved).toHaveLength(0);
  });

  it('rejects the same pass a second time', async () => {
    const store = memoryStore();
    const once = token();
    await submit(once, store);
    expect(await submit(once, store)).toEqual({
      ok: false,
      reason: OwnPassRejectionReason.Replayed,
    });
    expect(store.saved).toHaveLength(1);
  });

  it.each([
    ['another actor', { actor: OwnPassActor.Claude }],
    ['the web scope', { scopes: [OwnPassScope.Web] }],
    ['the auth scope', { scopes: [OwnPassScope.Database, OwnPassScope.Auth] }],
  ])('refuses %s here without using the pass up', async (_name, overrides) => {
    const store = memoryStore();
    expect(await submit(token(overrides), store)).toEqual({
      ok: false,
      reason: OwnPassRejectionReason.NotAllowedHere,
    });
    expect(store.saved).toHaveLength(0);
  });

  it('labels deploy work but never anything seen from a public address', async () => {
    const store = memoryStore();
    await submit(token({ scopes: [OwnPassScope.Server] }), store);
    const passes = store.saved.map((pass) => ({
      fromAddress: pass.fromAddress,
      pass: { v: 1, ...pass },
    }));
    const at = new Date(NOW + 60_000).toISOString();
    expect(ownWorkLabel(event({ source: 'host', detectedAt: at }), passes)).toBe(
      OwnPassActor.Deploy,
    );
    expect(ownWorkLabel(event({ source: '11.22.33.44', detectedAt: at }), passes)).toBeNull();
  });
});
