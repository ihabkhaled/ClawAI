import { generateKeyPairSync, randomBytes, sign as signWithKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { acceptOwnPass } from '../own-pass-store';
import type { StoredPass, AcceptedPassStore } from '../own-pass-store.types';
import {
  OwnPassActor,
  OwnPassRejectionReason,
  OwnPassScope,
  type OwnPassPublicKeys,
} from '../own-pass.types';

const NOW = 1_800_000_000_000;
const FROM_ADDRESS = '203.0.113.7';

interface KeyPair {
  privateKeyPem: string;
  publicKeyPem: string;
}

function generateKeyPair(): KeyPair {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
    publicKeyPem: publicKey.export({ format: 'pem', type: 'spki' }).toString(),
  };
}

const ownerKeys = generateKeyPair();
const strangerKeys = generateKeyPair();
const publicKeys: OwnPassPublicKeys = {
  [OwnPassActor.Owner]: [
    {
      publicKey: ownerKeys.publicKeyPem,
      validUntil: new Date(NOW + 30 * 86_400_000).toISOString(),
    },
  ],
};

function newNonce(): string {
  return randomBytes(18).toString('base64url');
}

function buildToken(options: { nonce?: string; signer?: KeyPair } = {}): string {
  const payload = {
    v: 1,
    actor: OwnPassActor.Owner,
    scopes: [OwnPassScope.Database],
    issuedAt: NOW,
    expiresAt: NOW + 15 * 60_000,
    nonce: options.nonce ?? newNonce(),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signer = options.signer ?? ownerKeys;
  const signature = signWithKey(null, Buffer.from(encodedPayload, 'utf8'), signer.privateKeyPem);
  return `${encodedPayload}.${signature.toString('base64url')}`;
}

/** Duplicate-key error shape the MongoDB driver throws. */
function duplicateKeyError(): Error {
  return Object.assign(new Error('E11000 duplicate key error'), { code: 11_000 });
}

/** In-memory stand-in for the Mongo store; `insert` is atomic per nonce. */
class FakeStore implements AcceptedPassStore {
  readonly accepted = new Map<string, StoredPass>();
  constructor(private readonly onInsert?: (accepted: StoredPass) => void) {}

  async isNonceUsed(nonce: string): Promise<boolean> {
    return this.accepted.has(nonce);
  }

  async insert(accepted: StoredPass): Promise<void> {
    this.onInsert?.(accepted);
    if (this.accepted.has(accepted.nonce)) throw duplicateKeyError();
    this.accepted.set(accepted.nonce, accepted);
  }

  async activeAt(timeMs: number): Promise<StoredPass[]> {
    return [...this.accepted.values()].filter(
      (one) => one.issuedAt <= timeMs && one.expiresAt >= timeMs,
    );
  }

  async recentNonces(limit: number): Promise<string[]> {
    return [...this.accepted.keys()].slice(0, Math.max(limit, 0));
  }
}

function accept(token: string, store: AcceptedPassStore, fromAddress = FROM_ADDRESS) {
  return acceptOwnPass({ token, fromAddress, publicKeys, nowMs: NOW + 1_000, store });
}

describe('acceptOwnPass', () => {
  it('accepts a valid pass once and stores it', async () => {
    const store = new FakeStore();
    const result = await accept(buildToken(), store);
    expect(result.ok).toBe(true);
    expect(store.accepted.size).toBe(1);
    const [stored] = [...store.accepted.values()];
    expect(stored?.fromAddress).toBe(FROM_ADDRESS);
    expect(stored?.actor).toBe(OwnPassActor.Owner);
    expect(stored?.acceptedAt).toBe(NOW + 1_000);
  });

  it('rejects the same token the second time as replayed', async () => {
    const store = new FakeStore();
    const token = buildToken();
    expect((await accept(token, store)).ok).toBe(true);
    const second = await accept(token, store);
    expect(second).toEqual({ ok: false, reason: OwnPassRejectionReason.Replayed });
    expect(store.accepted.size).toBe(1);
  });

  it('rejects as replayed when the insert races and loses on the unique nonce', async () => {
    const store = new FakeStore((accepted) => {
      // Simulate another submission winning between verification and our insert.
      store.accepted.set(accepted.nonce, { ...accepted, fromAddress: '198.51.100.9' });
    });
    const result = await accept(buildToken(), store);
    expect(result).toEqual({ ok: false, reason: OwnPassRejectionReason.Replayed });
    expect(store.accepted.size).toBe(1);
    expect([...store.accepted.values()][0]?.fromAddress).toBe('198.51.100.9');
  });

  it('stores nothing when the signature is not from a known key', async () => {
    const store = new FakeStore();
    const result = await accept(buildToken({ signer: strangerKeys }), store);
    expect(result).toEqual({ ok: false, reason: OwnPassRejectionReason.BadSignature });
    expect(store.accepted.size).toBe(0);
  });

  it('stores nothing when the from address cannot be parsed', async () => {
    const store = new FakeStore();
    const result = await accept(buildToken(), store, 'not-an-address');
    expect(result).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
    expect(store.accepted.size).toBe(0);
  });

  it('normalises the stored address', async () => {
    const store = new FakeStore();
    const result = await accept(buildToken(), store, '2001:DB8:0:0:0:0:0:1');
    expect(result.ok).toBe(true);
    expect([...store.accepted.values()][0]?.fromAddress).toBe('2001:db8::1');
  });
});
