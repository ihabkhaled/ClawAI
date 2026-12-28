import { generateKeyPairSync, randomBytes, sign as signWithKey } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { OWN_PASS_MAX_LIFETIME_MS, OWN_PASS_MAX_TOKEN_CHARS } from '../own-pass.constants';
import { verifyOwnPass } from '../own-pass';
import {
  OwnPassActor,
  OwnPassRejectionReason,
  OwnPassScope,
  type OwnPassPublicKeys,
} from '../own-pass.types';

const NOW = 1_800_000_000_000;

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
const claudeKeys = generateKeyPair();
const publicKeys: OwnPassPublicKeys = {
  [OwnPassActor.Owner]: ownerKeys.publicKeyPem,
  [OwnPassActor.Claude]: claudeKeys.publicKeyPem,
};

interface PassOverrides {
  v?: number;
  actor?: string;
  scopes?: string[];
  issuedAt?: number;
  expiresAt?: number;
  nonce?: string;
}

function newNonce(): string {
  return randomBytes(18).toString('base64url');
}

function buildToken(overrides: PassOverrides = {}, signer: KeyPair = ownerKeys): string {
  const payload = {
    v: overrides.v ?? 1,
    actor: overrides.actor ?? OwnPassActor.Owner,
    scopes: overrides.scopes ?? [OwnPassScope.Database],
    issuedAt: overrides.issuedAt ?? NOW,
    expiresAt: overrides.expiresAt ?? NOW + 15 * 60_000,
    nonce: overrides.nonce ?? newNonce(),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = signWithKey(null, Buffer.from(encodedPayload, 'utf8'), signer.privateKeyPem);
  return `${encodedPayload}.${signature.toString('base64url')}`;
}

function verify(token: string, options: { nonceUsed?: boolean; nowMs?: number } = {}) {
  return verifyOwnPass({
    token,
    publicKeys,
    nowMs: options.nowMs ?? NOW + 1_000,
    isNonceUsed: () => options.nonceUsed ?? false,
  });
}

describe('verifyOwnPass', () => {
  it('accepts a well-formed pass and returns the parsed payload', () => {
    const token = buildToken({ scopes: [OwnPassScope.Database, OwnPassScope.Server] });
    const result = verify(token);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pass.actor).toBe(OwnPassActor.Owner);
    expect(result.pass.scopes).toEqual([OwnPassScope.Database, OwnPassScope.Server]);
    expect(result.pass.v).toBe(1);
  });

  it('rejects a token signed by another actor key (bad-signature)', () => {
    const token = buildToken({ actor: OwnPassActor.Owner }, claudeKeys);
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.BadSignature });
  });

  it('rejects a pass whose actor names an actor with no configured key (bad-signature)', () => {
    const token = buildToken({ actor: OwnPassActor.Deploy });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.BadSignature });
  });

  it('rejects a tampered payload (bad-signature)', () => {
    const token = buildToken({ scopes: [OwnPassScope.Database] });
    const [encodedPayload, encodedSignature] = token.split('.');
    if (encodedPayload === undefined || encodedSignature === undefined)
      throw new Error('bad fixture');
    const payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    payload.scopes = [OwnPassScope.Database, OwnPassScope.Server];
    const tampered = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    expect(verify(`${tampered}.${encodedSignature}`)).toEqual({
      ok: false,
      reason: OwnPassRejectionReason.BadSignature,
    });
  });

  it('rejects garbage input without throwing (malformed)', () => {
    const cases = [
      '',
      'not-a-token',
      'a.b.c',
      '.',
      'abc.',
      '.abc',
      '!!!.???',
      'x'.repeat(OWN_PASS_MAX_TOKEN_CHARS + 1),
    ];
    for (const token of cases) {
      expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
    }
  });

  it('rejects a signed but unreadable payload (malformed)', () => {
    const encodedPayload = Buffer.from('not json', 'utf8').toString('base64url');
    const signature = signWithKey(
      null,
      Buffer.from(encodedPayload, 'utf8'),
      ownerKeys.privateKeyPem,
    );
    const token = `${encodedPayload}.${signature.toString('base64url')}`;
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
  });

  it('rejects duplicate scopes as malformed', () => {
    const token = buildToken({ scopes: [OwnPassScope.Web, OwnPassScope.Web] });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
  });

  it('rejects an unknown scope as malformed', () => {
    const token = buildToken({ scopes: ['everything'] });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
  });

  it('rejects an empty scope list as malformed', () => {
    const token = buildToken({ scopes: [] });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
  });

  it('rejects an unknown version as malformed', () => {
    const token = buildToken({ v: 2 });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
  });

  it('rejects a nonce shorter than the minimum as malformed', () => {
    const token = buildToken({ nonce: 'too-short' });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Malformed });
  });

  it('rejects a pass issued in the future beyond the skew (not-yet-valid)', () => {
    const issuedAt = NOW + 5 * 60_000;
    const token = buildToken({ issuedAt, expiresAt: issuedAt + 60_000 });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.NotYetValid });
  });

  it('accepts a pass issued slightly in the future within the skew', () => {
    const issuedAt = NOW + 2_000;
    const token = buildToken({ issuedAt, expiresAt: issuedAt + 60_000 });
    expect(verify(token).ok).toBe(true);
  });

  it('rejects an expired pass (expired)', () => {
    const token = buildToken({ issuedAt: NOW - 120_000, expiresAt: NOW - 90_000 });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.Expired });
  });

  it('rejects a pass claiming more than the maximum lifetime (too-long)', () => {
    const token = buildToken({
      issuedAt: NOW,
      expiresAt: NOW + OWN_PASS_MAX_LIFETIME_MS + 60_000,
    });
    expect(verify(token)).toEqual({ ok: false, reason: OwnPassRejectionReason.TooLong });
  });

  it('accepts a pass at exactly the maximum lifetime', () => {
    const token = buildToken({ issuedAt: NOW, expiresAt: NOW + OWN_PASS_MAX_LIFETIME_MS });
    expect(verify(token).ok).toBe(true);
  });

  it('rejects a pass whose nonce was already used (replayed)', () => {
    const token = buildToken();
    expect(verify(token, { nonceUsed: true })).toEqual({
      ok: false,
      reason: OwnPassRejectionReason.Replayed,
    });
  });

  it('reports a bad signature before parsing the payload (tampered body stays unread)', () => {
    const token = buildToken({ scopes: ['not-a-scope'] });
    const [encodedPayload, encodedSignature] = token.split('.');
    if (encodedPayload === undefined || encodedSignature === undefined)
      throw new Error('bad fixture');
    const forgedPayload = Buffer.from(
      JSON.stringify({
        v: 1,
        actor: OwnPassActor.Owner,
        scopes: ['everything'],
        issuedAt: NOW,
        expiresAt: NOW + 1,
        nonce: newNonce(),
      }),
      'utf8',
    ).toString('base64url');
    expect(verify(`${forgedPayload}.${encodedSignature}`)).toEqual({
      ok: false,
      reason: OwnPassRejectionReason.BadSignature,
    });
  });

  it('does not throw when the configured public key is unreadable', () => {
    const token = buildToken();
    const result = verifyOwnPass({
      token,
      publicKeys: { [OwnPassActor.Owner]: 'not a pem' },
      nowMs: NOW + 1_000,
      isNonceUsed: () => false,
    });
    expect(result).toEqual({ ok: false, reason: OwnPassRejectionReason.BadSignature });
  });
});
