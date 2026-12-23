import { randomBytes } from 'node:crypto';

import { INCIDENT_EVENTS_PATH } from '../../incidents/constants/incident-routes.constants';
import {
  INCIDENT_SIGNATURE_HEADER,
  INCIDENT_TIMESTAMP_HEADER,
} from '../../incidents/constants/incident-signature.constants';
import {
  aBatch,
  anEvent,
  IngestHarness,
  INSTALLATION_B,
  NO_SIDE_EFFECTS,
  USER_A,
  USER_B,
} from './support/ingest-harness.helper';

const UNAUTHORIZED = {
  message: 'Request could not be authenticated',
  code: 'INCIDENT_UNAUTHORIZED',
  statusCode: 401,
};

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

describe('POST incidents/events: authenticity (ADV-001 to ADV-026)', () => {
  const h = new IngestHarness();

  beforeAll(async () => {
    await h.start();
  });
  afterAll(async () => {
    await h.stop();
  });
  beforeEach(() => {
    h.reset();
  });

  function expectRefusedAsUnauthorized(reply: { status: number; body: unknown; text: string }) {
    expect(reply.status).toBe(401);
    expect(reply.body).toEqual(UNAUTHORIZED);
    expect(reply.text).not.toMatch(/stack|node_modules|\.ts:/u);
    expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
  }

  it('stores a correctly signed batch under the account of the token and answers 202', async () => {
    const installation = h.register();
    const event = anEvent();

    const reply = await h.post(installation, aBatch([event]));

    expect(reply.status).toBe(202);
    expect(reply.body).toEqual({ accepted: 1, duplicates: 0 });
    expect(h.storedRow(event['event_id'])).toMatchObject({
      userId: USER_A,
      keyId: installation.keyId,
    });
    expect(h.queue.announceStored).toHaveBeenCalledWith([event['event_id']]);
  });

  describe('the bearer token', () => {
    it('ADV-001: no Authorization header gives 401 and no row', async () => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, { token: null, headers: h.signHeaders(installation, body) });

      expectRefusedAsUnauthorized(reply);
    });

    it.each([
      ['empty', 'Bearer '],
      ['4 KB long', `Bearer ${randomBytes(3072).toString('base64url')}`],
      ['not a token', 'Bearer not.a.token'],
      ['another scheme', 'Basic dXNlcjpwYXNz'],
      ['two parts after the scheme', 'Bearer one two'],
    ])('ADV-002: a %s bearer value gives 401 without a stack trace', async (_name, header) => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, {
        token: null,
        headers: { authorization: header, ...h.signHeaders(installation, body) },
      });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-003: an expired access token gives 401', async () => {
      const installation = h.register();
      const body = aBatch();
      const past = Math.floor(Date.now() / 1000) - 600;

      const reply = await h.send(body, {
        token: h.token(USER_A, { iat: past - 600, exp: past }),
        headers: h.signHeaders(installation, body),
      });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-004: a token signed with another secret gives 401', async () => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, {
        token: h.token(USER_A, {}, randomBytes(32).toString('hex')),
        headers: h.signHeaders(installation, body),
      });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-005: a token with algorithm none gives 401', async () => {
      const installation = h.register();
      const body = aBatch();
      const now = Math.floor(Date.now() / 1000);
      const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({
        sub: USER_A,
        iat: now,
        exp: now + 600,
      })}.`;

      const reply = await h.send(body, {
        token: unsigned,
        headers: h.signHeaders(installation, body),
      });

      expectRefusedAsUnauthorized(reply);
    });

    it.each([
      ['audience', { aud: 'another-audience' }],
      ['issuer', { iss: 'another-issuer' }],
    ])('ADV-006: a valid token with the wrong %s gives 401', async (_name, claims) => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, {
        token: h.token(USER_A, claims),
        headers: h.signHeaders(installation, body),
      });

      expectRefusedAsUnauthorized(reply);
    });

    it.each([
      ['ADV-007: a desktop device token', 'device'],
      ['ADV-008: a mobile device token', 'mobile'],
    ])('%s is not a user token and gives no row', async (_name, tokenKind) => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, {
        token: h.token(USER_A, { tokenKind }),
        headers: h.signHeaders(installation, body),
      });

      expect([401, 403]).toContain(reply.status);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-022: the inter-service token is not a bearer for the intake', async () => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, {
        token: randomBytes(32).toString('hex'),
        headers: h.signHeaders(installation, body),
      });

      expectRefusedAsUnauthorized(reply);
    });
  });

  describe('the batch signature', () => {
    it('ADV-009: a valid token and no signature headers give 401 and the request is still charged', async () => {
      const reply = await h.send(aBatch());

      expectRefusedAsUnauthorized(reply);
      expect(h.budgets.consumeRequest).toHaveBeenCalledTimes(1);
    });

    it('ADV-010: a key that was never registered gives 401', async () => {
      const installation = h.register();
      h.keys.keys.clear();

      const reply = await h.post(installation, aBatch());

      expectRefusedAsUnauthorized(reply);
      expect(h.budgets.consumeRequest).toHaveBeenCalledTimes(1);
    });

    it('ADV-011: one byte changed in transit gives 401', async () => {
      const installation = h.register();
      const signed = aBatch([anEvent({ message: 'The tool did not answer' })]);
      const changed = signed.replace('did not answer', 'did not answes');

      const reply = await h.post(installation, changed, { signedBody: signed });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-012: a query string added after signing gives 401', async () => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, {
        token: h.token(USER_A),
        headers: h.signHeaders(installation, body),
        path: `${INCIDENT_EVENTS_PATH}?debug=1`,
      });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-012: a batch signed for another path gives 401', async () => {
      const installation = h.register();

      const reply = await h.post(installation, aBatch(), { path: '/api/v1/incidents/mine' });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-013: a batch signed for another method gives 401', async () => {
      const installation = h.register();

      const reply = await h.post(installation, aBatch(), { method: 'PUT' });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-014: a key of user A under the token of user B gives 401 for both accounts', async () => {
      const installation = h.register(USER_A);
      const body = aBatch();

      const reply = await h.send(body, {
        token: h.token(USER_B),
        headers: h.signHeaders(installation, body),
      });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-015: the server hashes the bytes it received and ignores a body-hash header', async () => {
      const installation = h.register();
      const signed = aBatch([anEvent({ message: 'first text' })]);
      const forged = aBatch([anEvent({ message: 'forged text' })]);

      const reply = await h.send(forged, {
        token: h.token(USER_A),
        headers: {
          ...h.signHeaders(installation, forged, { signedBody: signed }),
          'x-claw-body-sha256': 'a'.repeat(64),
          digest: `sha-256=${'a'.repeat(44)}`,
        },
      });

      expectRefusedAsUnauthorized(reply);
    });

    it.each([
      ['truncated', (signature: string) => signature.slice(0, 40)],
      ['too long', (signature: string) => `${signature}AAAA`],
      ['not base64', () => `!${'?'.repeat(85)}`],
      ['empty', () => ''],
      ['a 32 byte value', () => 'A'.repeat(43)],
      [
        'flipped',
        (signature: string) => `${signature.startsWith('A') ? 'B' : 'A'}${signature.slice(1)}`,
      ],
    ])('ADV-016: a signature that is %s gives 401, never 500', async (_name, change) => {
      const installation = h.register();
      const body = aBatch();
      const headers = h.signHeaders(installation, body);
      const original = headers[INCIDENT_SIGNATURE_HEADER] ?? '';

      const reply = await h.send(body, {
        token: h.token(USER_A),
        headers: { ...headers, [INCIDENT_SIGNATURE_HEADER]: change(original) },
      });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-017: a key revoked a moment ago stops working at once', async () => {
      const installation = h.register();
      expect((await h.post(installation, aBatch())).status).toBe(202);
      h.keys.keys.delete(installation.keyId);

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(401);
      expect(reply.body).toEqual(UNAUTHORIZED);
      expect(h.table.rows.size).toBe(1);
    });

    it('a timestamp changed after signing gives 401, because the signature covers it', async () => {
      const installation = h.register();
      const body = aBatch();
      const headers = h.signHeaders(installation, body);
      const later = String(Number(headers[INCIDENT_TIMESTAMP_HEADER]) + 1);

      const reply = await h.send(body, {
        token: h.token(USER_A),
        headers: { ...headers, [INCIDENT_TIMESTAMP_HEADER]: later },
      });

      expectRefusedAsUnauthorized(reply);
    });

    it('ADV-034: the bytes of installation A sent by installation B give 401', async () => {
      const installationB = h.register(USER_A, INSTALLATION_B);

      const reply = await h.post(installationB, aBatch());

      expectRefusedAsUnauthorized(reply);
    });

    it('answers every kind of refusal with the same body', async () => {
      const installation = h.register();
      const body = aBatch();
      const stale = await h.post(installation, body, { timestamp: '1700000000' });
      const noHeaders = await h.send(body);
      const noToken = await h.send(body, { token: null });

      expect([stale.text, noHeaders.text, noToken.text]).toEqual(
        Array(3).fill(JSON.stringify(UNAUTHORIZED)),
      );
    });
  });

  describe('identity claimed in the body', () => {
    it.each([
      ['userId', { userId: USER_B }],
      ['tenantId', { tenantId: 'tenant-b' }],
      ['role', { role: 'ADMIN' }],
      ['approval', { approval: 'APPROVED' }],
      ['severity', { severity: 'CRITICAL' }],
    ])('ADV-021: a top-level %s is refused and nothing is stored', async (_name, extra) => {
      const installation = h.register();

      const reply = await h.post(installation, aBatch([anEvent()], extra));

      expect(reply.status).toBe(400);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it.each([
      ['user_id', { user_id: USER_B }],
      ['role', { role: 'ADMIN' }],
      ['approval', { approval: true }],
    ])('ADV-021: an event field %s is refused and nothing is stored', async (_name, extra) => {
      const installation = h.register();

      const reply = await h.post(installation, aBatch([anEvent(extra)]));

      expect(reply.status).toBe(400);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });
  });

  describe('switches and enrolment', () => {
    it('ADV-026: an account that is not enrolled is refused and nothing is stored', async () => {
      h.config.isEnrolled.mockImplementation(async (userId: string) => userId === USER_A);
      const installationB = h.register(USER_B);

      const reply = await h.post(installationB, aBatch());

      expect(reply.status).toBe(403);
      expect(reply.body).toMatchObject({ code: 'INCIDENT_DISABLED' });
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('answers a switched-off service and a missing enrolment with the same body', async () => {
      const installation = h.register();
      h.config.isOn.mockImplementation(async () => false);
      const off = await h.post(installation, aBatch());
      h.config.isOn.mockImplementation(async () => true);
      h.config.isEnrolled.mockImplementation(async () => false);
      const notEnrolled = await h.post(installation, aBatch());

      expect(off.status).toBe(403);
      expect(notEnrolled.text).toBe(off.text);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-207: with the uploads switch OFF a signed batch gets the same 403 and nothing is stored', async () => {
      const installation = h.register();
      h.config.isOn.mockImplementation(async (key: unknown) => key !== 'uploads');

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(403);
      expect(reply.body).toMatchObject({ code: 'INCIDENT_DISABLED' });
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
      expect(h.metrics.increment).toHaveBeenCalledWith('refusals', 1, { reason: 'uploads_off' });
    });

    it('refuses with 503 and stores nothing when the switches cannot be read', async () => {
      const installation = h.register();
      h.config.isOn.mockImplementation(async () => {
        throw new Error('table unreadable');
      });

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(503);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });
  });
});
