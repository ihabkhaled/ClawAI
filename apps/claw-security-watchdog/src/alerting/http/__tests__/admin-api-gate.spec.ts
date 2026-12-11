import type { IncomingMessage } from 'node:http';
import jwt from 'jsonwebtoken';
import { describe, expect, it, vi } from 'vitest';

import { loadSelfProtectionConfig } from '../../../self-protection/config';
import {
  createAdminApiGate,
  FORGED_TOKEN_EVENT_KIND,
  SIGNED_IN_BUDGET_MULTIPLIER,
  type AdminApiGate,
} from '../admin-api-gate';

const SECRET = 'gate-test-secret';
const NGINX_PEER = '172.18.0.5';
const ATTACKER = '45.45.45.45';

const config = {
  ...loadSelfProtectionConfig(),
  adminApiThrottleMaxRequests: 20,
  selfFailureThreshold: 3,
};

function setup(secret: string | null = SECRET): {
  gate: AdminApiGate;
  emit: ReturnType<typeof vi.fn>;
} {
  const emit = vi.fn();
  return { gate: createAdminApiGate({ config, secret: () => secret, emit }), emit };
}

function request(
  token: string | null,
  address = ATTACKER,
  peer = NGINX_PEER,
  extra: Record<string, string> = {},
): IncomingMessage {
  return {
    headers: {
      'x-real-ip': address,
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...extra,
    },
    socket: { remoteAddress: peer },
  } as unknown as IncomingMessage;
}

const forged = jwt.sign({ sub: 'admin-1' }, 'guessed-secret');
const valid = jwt.sign({ sub: 'admin-1' }, SECRET, { expiresIn: '1h' });
const expired = jwt.sign({ sub: 'admin-1', exp: 1_000 }, SECRET);
const unsigned = `${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from(
  '{"sub":"admin-1"}',
).toString('base64url')}.`;

async function attack(gate: AdminApiGate, token: string, times: number, address = ATTACKER) {
  for (let index = 0; index < times; index += 1) {
    await gate(request(token, address));
  }
}

describe('admin API gate: forged tokens', () => {
  it('bans an address after the threshold and raises exactly one event', async () => {
    const { gate, emit } = setup();

    await attack(gate, forged, 10);

    expect(await gate(request(forged))).toMatchObject({
      statusCode: 429,
      errorCode: 'TEMPORARILY_BANNED',
    });
    expect(await gate(request(null))).toMatchObject({ errorCode: 'TEMPORARILY_BANNED' });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toMatchObject({
      source: ATTACKER,
      severity: 'suspicious',
      rawEvidence: { kind: FORGED_TOKEN_EVENT_KIND, ip: ATTACKER },
    });
    expect(JSON.stringify(emit.mock.calls[0]?.[0])).not.toContain(forged);
  });

  it('counts an unsigned (alg none) token as forged', async () => {
    const { gate, emit } = setup();

    await attack(gate, unsigned, 3);

    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('never refuses the signed-in admin, even from a banned address', async () => {
    const { gate } = setup();
    await attack(gate, forged, 5);

    expect(await gate(request(valid))).toBeNull();
    expect(await gate(request(expired))).toBeNull();
  });

  it('never counts an expired token: a dashboard polling past expiry is not an attack', async () => {
    const { gate, emit } = setup();

    await attack(gate, expired, 50);

    expect(emit).not.toHaveBeenCalled();
    expect(await gate(request(null))).toBeNull();
  });

  it('never counts a request with no token', async () => {
    const { gate, emit } = setup();

    for (let index = 0; index < 10; index += 1) {
      expect(await gate(request(null))).toBeNull();
    }
    expect(emit).not.toHaveBeenCalled();
  });

  it('bans by the real address, not by nginx, so others are unaffected', async () => {
    const { gate } = setup();
    await attack(gate, forged, 5);

    expect(await gate(request(null, '46.46.46.46'))).toBeNull();
  });

  it('is not escaped by a new X-Forwarded-For', async () => {
    const { gate } = setup();
    await attack(gate, forged, 5);

    expect(
      await gate(request(forged, ATTACKER, NGINX_PEER, { 'x-forwarded-for': '1.2.3.4' })),
    ).toMatchObject({ errorCode: 'TEMPORARILY_BANNED' });
  });

  it('ignores X-Real-IP from a public peer, so a direct caller cannot ban someone else', async () => {
    const { gate, emit } = setup();
    for (let index = 0; index < 4; index += 1) {
      await gate(request(forged, '46.46.46.46', ATTACKER));
    }

    expect(emit.mock.calls[0]?.[0]).toMatchObject({ source: ATTACKER });
    expect(await gate(request(null, '46.46.46.46'))).toBeNull();
  });

  it('bans nobody when no secret is configured', async () => {
    const { gate, emit } = setup(null);

    await attack(gate, forged, 10);

    expect(emit).not.toHaveBeenCalled();
  });
});

describe('admin API gate: request limit', () => {
  it('limits anonymous requests per address', async () => {
    const { gate } = setup();
    for (let index = 0; index < 20; index += 1) {
      expect(await gate(request(null))).toBeNull();
    }

    expect(await gate(request(null))).toMatchObject({ statusCode: 429, errorCode: 'RATE_LIMITED' });
    expect(await gate(request(null, '46.46.46.46'))).toBeNull();
    // The admin shares the address and is on a budget of their own.
    expect(await gate(request(valid))).toBeNull();
  });

  it('gives a signed-in user a far larger budget, which is still a limit', async () => {
    const { gate } = setup();
    const budget = 20 * SIGNED_IN_BUDGET_MULTIPLIER;
    for (let index = 0; index < budget; index += 1) {
      expect(await gate(request(valid, `47.0.0.${index % 200}`))).toBeNull();
    }

    expect(await gate(request(valid))).toMatchObject({ errorCode: 'RATE_LIMITED' });
  });
});
