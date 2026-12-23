import { randomBytes } from 'node:crypto';

import { IncidentMetric } from '../../incidents/enums/incident-metric.enum';
import {
  aBatch,
  anEvent,
  IngestHarness,
  NO_SIDE_EFFECTS,
  unixSeconds,
  USER_A,
} from './support/ingest-harness.helper';

const FRESH_BATCHES_SENT = 20;

describe('POST incidents/events: replay, freshness and ordering (ADV-027 to ADV-040)', () => {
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

  describe('freshness', () => {
    it('ADV-028: a batch signed outside the skew window is stale', async () => {
      const installation = h.register();

      const reply = await h.post(installation, aBatch(), { timestamp: unixSeconds(-3600) });

      expect(reply.status).toBe(401);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-028: a batch inside the window, in the past or the future, is accepted', async () => {
      const installation = h.register();

      const past = await h.post(installation, aBatch([anEvent()]), { timestamp: unixSeconds(-60) });
      const future = await h.post(installation, aBatch([anEvent()]), {
        timestamp: unixSeconds(60),
      });

      expect([past.status, future.status]).toEqual([202, 202]);
    });

    it('ADV-029: a timestamp beyond the allowed future skew is refused', async () => {
      const installation = h.register();

      const reply = await h.post(installation, aBatch(), { timestamp: unixSeconds(3600) });

      expect(reply.status).toBe(401);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it.each([
      ['not a number', 'abc'],
      ['negative', '-123456789'],
      ['in milliseconds', String(Date.now())],
      ['with 13 or more digits', '1'.repeat(16)],
      ['too short', '170000000'],
      ['a decimal', '1700000000.5'],
      ['an exponent', '1.7e9'],
      ['empty', ''],
    ])('ADV-030: a timestamp that is %s is refused', async (_name, timestamp) => {
      const installation = h.register();

      const reply = await h.post(installation, aBatch(), { timestamp });

      expect(reply.status).toBe(401);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });
  });

  describe('replay of the same bytes', () => {
    it('ADV-027: the exact bytes again inside the window store one row and count a duplicate', async () => {
      const installation = h.register();
      const event = anEvent();
      const body = aBatch([event]);
      const headers = h.signHeaders(installation, body);
      const send = () => h.send(body, { token: h.token(USER_A), headers });

      const first = await send();
      const replay = await send();

      expect(first.body).toEqual({ accepted: 1, duplicates: 0 });
      expect(replay.status).toBe(202);
      expect(replay.body).toEqual({ accepted: 0, duplicates: 1 });
      expect(h.table.rows.size).toBe(1);
      expect(h.queue.announceStored).toHaveBeenCalledTimes(1);
      expect(h.metrics.increment).toHaveBeenCalledWith(IncidentMetric.EVENTS_DUPLICATE, 1);
    });

    it('ADV-039: many parallel copies of one batch leave one row and one queue message', async () => {
      const installation = h.register();
      const body = aBatch([anEvent()]);
      const headers = h.signHeaders(installation, body);

      const replies = await Promise.all(
        Array.from({ length: FRESH_BATCHES_SENT }, () =>
          h.send(body, { token: h.token(USER_A), headers }),
        ),
      );

      expect(replies.every((reply) => reply.status === 202)).toBe(true);
      expect(replies.filter((reply) => reply.body['accepted'] === 1)).toHaveLength(1);
      expect(h.table.rows.size).toBe(1);
      expect(h.queue.announceStored).toHaveBeenCalledTimes(1);
    });

    it('ADV-040: a batch accepted before a revocation is refused after it', async () => {
      const installation = h.register();
      const body = aBatch([anEvent()]);
      const headers = h.signHeaders(installation, body);
      expect((await h.send(body, { token: h.token(USER_A), headers })).status).toBe(202);
      h.keys.keys.delete(installation.keyId);

      const replay = await h.send(body, { token: h.token(USER_A), headers });

      expect(replay.status).toBe(401);
      expect(h.table.rows.size).toBe(1);
      expect(h.queue.announceStored).toHaveBeenCalledTimes(1);
    });

    it('ADV-035: a key that is no longer in its grace period gives 401', async () => {
      const installation = h.register();
      h.keys.keys.delete(installation.keyId);

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(401);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });
  });

  describe('nonces', () => {
    it('ADV-031: a used nonce with a different body gives 401 and stores nothing more', async () => {
      const installation = h.register();
      const nonce = randomBytes(24).toString('base64url');
      expect((await h.post(installation, aBatch([anEvent()]), { nonce })).status).toBe(202);

      const reuse = await h.post(installation, aBatch([anEvent()]), { nonce });

      expect(reuse.status).toBe(401);
      expect(h.table.rows.size).toBe(1);
    });

    it('does not spend a nonce on a request whose signature is wrong', async () => {
      const installation = h.register();
      const nonce = randomBytes(24).toString('base64url');
      const body = aBatch();
      await h.post(installation, body, { nonce, signedBody: aBatch([anEvent()]) });

      const honest = await h.post(installation, body, { nonce });

      expect(honest.status).toBe(202);
    });

    it('ADV-036: a nonce store that is down gives 503 with a bounded Retry-After and stores nothing', async () => {
      const installation = h.register();
      h.nonces.isDown = true;

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(503);
      expect(reply.body).toMatchObject({ code: 'INCIDENT_UNAVAILABLE' });
      expect(Number(reply.retryAfter)).toBeGreaterThan(0);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });
  });

  describe('event ids', () => {
    it('ADV-032: the same event id in a new batch with a new nonce is accepted as a duplicate', async () => {
      const installation = h.register();
      const event = anEvent();
      await h.post(installation, aBatch([event]));

      const again = await h.post(installation, aBatch([event]));

      expect(again.status).toBe(202);
      expect(again.body).toEqual({ accepted: 0, duplicates: 1 });
      expect(h.table.rows.size).toBe(1);
    });

    it('ADV-032: an upper-case spelling of a stored id is the same event', async () => {
      const installation = h.register();
      const event = anEvent();
      await h.post(installation, aBatch([event]));

      const again = await h.post(
        installation,
        aBatch([{ ...event, event_id: String(event['event_id']).toUpperCase() }]),
      );

      expect(again.body).toMatchObject({ accepted: 0, duplicates: 1 });
      expect(h.table.rows.size).toBe(1);
    });

    it('ADV-033: the same id with other content keeps the first write and counts the mismatch', async () => {
      const installation = h.register();
      const event = anEvent({ message: 'first account of the failure' });
      await h.post(installation, aBatch([event]));

      const changed = await h.post(
        installation,
        aBatch([{ ...event, message: 'a rewritten account' }]),
      );

      expect(changed.status).toBe(202);
      expect(changed.body).toEqual({ accepted: 0, duplicates: 1 });
      expect(h.storedRow(event['event_id'])).toMatchObject({
        sanitizedMessage: 'first account of the failure',
        mismatchCount: 1,
      });
      expect(h.metrics.increment).toHaveBeenCalledWith(IncidentMetric.EVENTS_MISMATCHED, 1);
    });

    it('does not move the mismatch counter of another account when it sends that id', async () => {
      const first = h.register();
      const second = h.register('user-b');
      const event = anEvent({ message: 'owned by user a' });
      await h.post(first, aBatch([event]));

      const other = await h.post(second, aBatch([{ ...event, message: 'claimed by user b' }]));

      expect(other.body).toEqual({ accepted: 0, duplicates: 1 });
      expect(h.storedRow(event['event_id'])).toMatchObject({
        userId: USER_A,
        sanitizedMessage: 'owned by user a',
        mismatchCount: 0,
      });
    });

    it('two copies of an id in one batch store one row', async () => {
      const installation = h.register();
      const event = anEvent();

      const reply = await h.post(installation, aBatch([event, event]));

      expect(reply.body).toEqual({ accepted: 1, duplicates: 1 });
      expect(h.table.rows.size).toBe(1);
    });
  });

  describe('sequence numbers', () => {
    it('ADV-038: sequences that go backwards or repeat are stored as data', async () => {
      const installation = h.register();
      const events = [5, 3, 3, 0].map((sequence) => anEvent({ sequence }));

      const reply = await h.post(installation, aBatch(events));

      expect(reply.body).toEqual({ accepted: 4, duplicates: 0 });
      expect(h.table.rows.size).toBe(4);
    });
  });
});
