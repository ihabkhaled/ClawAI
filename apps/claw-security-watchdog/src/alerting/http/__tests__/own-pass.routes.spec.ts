import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { StoredPass } from '../../../own-pass/own-pass-store.types';
import { OwnPassActor } from '../../../own-pass/own-pass.types';
import { handleAcceptOwnPass } from '../own-pass.routes';
import { TEST_JWT_SECRET, signTestAccessToken } from './support/sign-test-token';

const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const publicKeys = {
  [OwnPassActor.Claude]: [
    {
      publicKey: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
      validUntil: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    },
  ],
};

function passToken(): string {
  const now = Date.now();
  const body = Buffer.from(
    JSON.stringify({
      v: 1,
      actor: OwnPassActor.Claude,
      scopes: ['server'],
      issuedAt: now,
      expiresAt: now + 60_000,
      nonce: randomBytes(18).toString('base64url'),
    }),
  ).toString('base64url');
  return `${body}.${sign(null, Buffer.from(body), privateKey).toString('base64url')}`;
}

function request(body: unknown): IncomingMessage {
  return Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
    headers: { 'x-real-ip': '203.0.113.7' },
    socket: { remoteAddress: '172.18.0.2' },
  }) as unknown as IncomingMessage;
}

function deps() {
  const stored: StoredPass[] = [];
  return {
    stored,
    publicKeys,
    sessions: () => Promise.resolve({ revoked: false, passwordChangeSatisfied: true }),
    store: {
      isNonceUsed: () => Promise.resolve(false),
      insert: (pass: StoredPass) => Promise.resolve(void stored.push(pass)),
      activeAt: () => Promise.resolve(stored),
      recentNonces: () => Promise.resolve([]),
    },
  };
}

const admin = () => `Bearer ${signTestAccessToken({})}`;

describe('POST /api/admin/watchdog/own-pass', () => {
  beforeAll(() => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
  });
  afterAll(() => {
    delete process.env['JWT_SECRET'];
  });

  it('accepts a signed pass and records the address nginx saw', async () => {
    const d = deps();
    const result = await handleAcceptOwnPass(admin(), request({ token: passToken() }), d);
    expect(result.statusCode).toBe(200);
    expect(d.stored[0]?.fromAddress).toBe('203.0.113.7');
  });

  it('refuses a caller who is not signed in, even with a good pass', async () => {
    const d = deps();
    await expect(
      handleAcceptOwnPass(undefined, request({ token: passToken() }), d),
    ).rejects.toMatchObject({ statusCode: 401 });
    expect(d.stored).toHaveLength(0);
  });

  it('refuses a bad body and a bad signature', async () => {
    const d = deps();
    await expect(handleAcceptOwnPass(admin(), request({}), d)).rejects.toMatchObject({
      statusCode: 400,
    });
    await expect(
      handleAcceptOwnPass(admin(), request({ token: `${passToken()}x` }), d),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(d.stored).toHaveLength(0);
  });
});
