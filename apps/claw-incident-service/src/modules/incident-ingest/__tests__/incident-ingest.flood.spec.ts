import { gzipSync } from 'node:zlib';

import {
  IncidentBudgetOutcome,
  IncidentBudgetScope,
} from '../../incidents/enums/incident-decision.enum';
import { storedRow } from '../../tunable-settings/__tests__/support/settings-reader.helper';
import {
  aBatch,
  anEvent,
  IngestHarness,
  INSTALLATION_A,
  NO_SIDE_EFFECTS,
  USER_A,
} from './support/ingest-harness.helper';

const BODY_CEILING = 262_144;
const BATCH_CEILING = 50;

function padded(batch: string, totalBytes: number): string {
  return batch + ' '.repeat(Math.max(0, totalBytes - Buffer.byteLength(batch)));
}

describe('POST incidents/events: flood, size and cost (ADV-041 to ADV-067)', () => {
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

  describe('budgets', () => {
    it.each([
      IncidentBudgetScope.ADDRESS,
      IncidentBudgetScope.ACCOUNT,
      IncidentBudgetScope.NEW_ACCOUNT,
      IncidentBudgetScope.INSTALLATION,
      IncidentBudgetScope.KEY,
      IncidentBudgetScope.GLOBAL,
    ])(
      'ADV-042, ADV-044, ADV-046: an exceeded %s budget gives 429 with its Retry-After',
      async (scope) => {
        const installation = h.register();
        h.budgets.consumeRequest.mockImplementation(async () => ({
          outcome: IncidentBudgetOutcome.EXCEEDED,
          retryAfterSeconds: 7,
          scope,
        }));

        const reply = await h.post(installation, aBatch());

        expect(reply.status).toBe(429);
        expect(reply.body).toMatchObject({ code: 'INCIDENT_RATE_LIMITED' });
        expect(reply.retryAfter).toBe('7');
        expect(h.budgets.consumeEvents).not.toHaveBeenCalled();
        expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
        expect(h.metrics.increment).toHaveBeenCalledWith('refusals', 1, {
          reason: 'budget',
          scope,
        });
      },
    );

    it('looks the key up only after the lookup budget allowed it (made-up key ids are not free reads)', async () => {
      const installation = h.register();
      h.budgets.consumeLookup.mockImplementation(async () => ({
        outcome: IncidentBudgetOutcome.EXCEEDED,
        retryAfterSeconds: 9,
        scope: IncidentBudgetScope.LOOKUP_ACCOUNT,
      }));

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(429);
      expect(reply.retryAfter).toBe('9');
      expect(h.keys.findSigningKey).not.toHaveBeenCalled();
      expect(h.budgets.consumeRequest).not.toHaveBeenCalled();
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('a lookup budget that cannot answer is the 503 and reads no key', async () => {
      const installation = h.register();
      h.budgets.consumeLookup.mockImplementation(async () =>
        Promise.reject(new Error('redis down')),
      );

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(503);
      expect(h.keys.findSigningKey).not.toHaveBeenCalled();
    });

    it('ADV-049, ADV-050: a budget that cannot answer gives 503 with Retry-After', async () => {
      const installation = h.register();
      h.budgets.consumeRequest.mockImplementation(async () => ({
        outcome: IncidentBudgetOutcome.UNAVAILABLE,
        retryAfterSeconds: 3,
        scope: IncidentBudgetScope.ADDRESS,
      }));

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(503);
      expect(reply.retryAfter).toBe('3');
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it.each([
      ['an error', async () => Promise.reject(new Error('redis down'))],
      ['no reply', async () => undefined],
      ['null', async () => null],
      ['an empty object', async () => ({})],
      ['an unknown outcome', async () => ({ outcome: 'MAYBE' })],
      ['a refusal with no wait', async () => ({ outcome: IncidentBudgetOutcome.EXCEEDED })],
      ['a string', async () => 'ALLOWED'],
    ])(
      'ADV-051: a request budget that answers with %s is a refusal, never an allow',
      async (_name, reply) => {
        const installation = h.register();
        h.budgets.consumeRequest.mockImplementation(reply as () => Promise<never>);

        const answer = await h.post(installation, aBatch());

        expect(answer.status).toBe(503);
        expect(answer.body).toMatchObject({ code: 'INCIDENT_UNAVAILABLE' });
        expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
      },
    );

    it('ADV-051: an event budget that answers with garbage is a refusal too', async () => {
      const installation = h.register();
      h.budgets.consumeEvents.mockImplementation(async () => ({ outcome: 'ALLOWED ' }) as never);

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(503);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-043: an exceeded event budget gives 429 and stores nothing', async () => {
      const installation = h.register();
      h.budgets.consumeEvents.mockImplementation(async () => ({
        outcome: IncidentBudgetOutcome.EXCEEDED,
        retryAfterSeconds: 11,
        scope: IncidentBudgetScope.ACCOUNT_EVENTS_DAY,
      }));

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(429);
      expect(reply.retryAfter).toBe('11');
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-066: a key of a new account is charged at the new-account tier and still accepted', async () => {
      const installation = h.register();
      h.keys.keys.set(installation.keyId, { ...installation.key, isNewAccount: true });

      const reply = await h.post(installation, aBatch());

      expect(reply.status).toBe(202);
      expect(h.budgets.consumeRequest).toHaveBeenCalledWith(
        expect.objectContaining({ isNewAccount: true, userId: USER_A, keyId: installation.keyId }),
      );
    });

    it('charges a request with an unknown key to the account, so guessing keys is not free', async () => {
      const installation = h.register();
      h.keys.keys.clear();

      await h.post(installation, aBatch());

      expect(h.budgets.consumeRequest).toHaveBeenCalledWith(
        expect.objectContaining({ keyId: `unregistered:${USER_A}`, isNewAccount: true }),
      );
    });
  });

  describe('size', () => {
    it('ADV-054: a body one byte over the limit gives 413 before anything is read', async () => {
      const installation = h.register();
      const body = padded(aBatch(), BODY_CEILING + 1);

      const reply = await h.post(installation, body);

      expect(reply.status).toBe(413);
      expect(reply.body).toMatchObject({ code: 'INCIDENT_BODY_TOO_LARGE' });
      expect(h.budgets.consumeRequest).not.toHaveBeenCalled();
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-055: a chunked body past the limit is refused with 413', async () => {
      const installation = h.register();
      const chunk = Buffer.alloc(65_536, 0x20);

      const reply = await h.send(aBatch(), {
        token: h.token(USER_A),
        headers: h.signHeaders(installation, aBatch()),
        chunks: [Buffer.from(aBatch()), chunk, chunk, chunk, chunk, chunk],
      });

      expect(reply.status).toBe(413);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it.each(['gzip', 'deflate', 'br'])(
      'ADV-059: a %s body is refused with 415',
      async (encoding) => {
        const installation = h.register();
        const bomb = gzipSync(Buffer.alloc(8 * 1024 * 1024, 0x20));

        const reply = await h.send(bomb, {
          token: h.token(USER_A),
          headers: { ...h.signHeaders(installation, bomb), 'content-encoding': encoding },
        });

        expect(bomb.length).toBeLessThan(BODY_CEILING);
        expect(reply.status).toBe(415);
        expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
      },
    );
  });

  describe('work before the schema', () => {
    it('ADV-057: JSON nested 1000 levels deep gives 400 and is charged as one event', async () => {
      const installation = h.register();
      const body = `${'['.repeat(1000)}${']'.repeat(1000)}`;

      const reply = await h.post(installation, body);

      expect(reply.status).toBe(400);
      expect(h.budgets.consumeEvents).toHaveBeenCalledWith({ userId: USER_A, eventCount: 1 });
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-058: an array of 60 000 items is counted, charged at the ceiling and refused', async () => {
      const installation = h.register();
      const body = `{"schema_version":1,"installation_id":"${INSTALLATION_A}","events":[${Array(60_000).fill('0').join(',')}]}`;

      const reply = await h.post(installation, body);

      expect(Buffer.byteLength(body)).toBeLessThan(BODY_CEILING);
      expect(reply.status).toBe(400);
      expect(h.budgets.consumeEvents).toHaveBeenCalledWith({
        userId: USER_A,
        eventCount: BATCH_CEILING,
      });
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('ADV-058: a batch of 51 valid events is refused as a whole', async () => {
      const installation = h.register();
      const events = Array.from({ length: BATCH_CEILING + 1 }, () => anEvent());

      const reply = await h.post(installation, aBatch(events));

      expect(reply.status).toBe(400);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('a batch of exactly 50 events is accepted', async () => {
      const installation = h.register();
      const events = Array.from({ length: BATCH_CEILING }, () => anEvent());

      const reply = await h.post(installation, aBatch(events));

      expect(reply.body).toEqual({ accepted: BATCH_CEILING, duplicates: 0 });
      expect(h.budgets.consumeEvents).toHaveBeenCalledWith({
        userId: USER_A,
        eventCount: BATCH_CEILING,
      });
    });

    it('ADV-060: one valid and 49 invalid events are charged for all 50 and store nothing', async () => {
      const installation = h.register();
      const events = [
        anEvent(),
        ...Array.from({ length: 49 }, () => anEvent({ outcome: 'MAYBE' })),
      ];

      const reply = await h.post(installation, aBatch(events));

      expect(reply.status).toBe(400);
      expect(h.budgets.consumeEvents).toHaveBeenCalledWith({
        userId: USER_A,
        eventCount: BATCH_CEILING,
      });
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('charges a body that is not JSON as one event', async () => {
      const installation = h.register();

      const reply = await h.post(installation, '{ not json');

      expect(reply.status).toBe(400);
      expect(h.budgets.consumeEvents).toHaveBeenCalledWith({ userId: USER_A, eventCount: 1 });
    });
  });
});

describe('POST incidents/events: limits an operator has lowered', () => {
  const h = new IngestHarness();

  beforeAll(async () => {
    await h.start([
      storedRow('incident.maxBodyBytes', '16384'),
      storedRow('incident.maxEventsPerBatch', '3'),
    ]);
  });
  afterAll(async () => {
    await h.stop();
  });
  beforeEach(() => {
    h.reset();
  });

  it('ADV-054: a body over the lowered limit gives 413 inside the service, before parsing', async () => {
    const installation = h.register();
    const body = padded(aBatch(), 16_385);

    const reply = await h.post(installation, body);

    expect(reply.status).toBe(413);
    expect(reply.body).toMatchObject({ code: 'INCIDENT_BODY_TOO_LARGE' });
    expect(h.budgets.consumeRequest).not.toHaveBeenCalled();
    expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
  });

  it('ADV-058: a batch over the lowered event count is refused', async () => {
    const installation = h.register();

    const reply = await h.post(installation, aBatch(Array.from({ length: 4 }, () => anEvent())));

    expect(reply.status).toBe(400);
    expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
  });

  it('accepts a batch inside both lowered limits', async () => {
    const installation = h.register();

    const reply = await h.post(installation, aBatch(Array.from({ length: 3 }, () => anEvent())));

    expect(reply.body).toEqual({ accepted: 3, duplicates: 0 });
  });
});
