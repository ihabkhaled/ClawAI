import {
  aBatch,
  anEvent,
  IngestHarness,
  INSTALLATION_A,
  INSTALLATION_B,
  NO_SIDE_EFFECTS,
  USER_A,
} from './support/ingest-harness.helper';

const DAY_MS = 86_400_000;

/** A sender that posts raw text it signed itself, so only the content decides the answer. */
function rawBatch(eventsJson: string): string {
  return `{"schema_version":1,"installation_id":"${INSTALLATION_A}","events":${eventsJson}}`;
}

describe('POST incidents/events: schema and injection (ADV-068 to ADV-096)', () => {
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

  async function expectRefused(body: string | Buffer, status = 400): Promise<void> {
    const reply = await h.post(h.register(), body);
    expect(reply.status).toBe(status);
    expect(reply.text).not.toMatch(/stack|node_modules|zod|\.ts:/u);
    expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
  }

  describe('the contract', () => {
    it('ADV-068: an unknown top-level field refuses the batch', async () => {
      await expectRefused(aBatch([anEvent()], { note: 'extra' }));
    });

    it('ADV-069: an unknown event field refuses the batch', async () => {
      await expectRefused(aBatch([anEvent({ extra: { nested: true } })]));
    });

    it.each([
      ['event_type', 'EXPLOIT'],
      ['os_family', 'TEMPLEOS'],
      ['outcome', 'MAYBE'],
      ['consent_category', 'EVERYTHING'],
      ['operation_class', 'ROOT'],
      ['severity_hint', 'APOCALYPSE'],
    ])('ADV-070: an %s outside its set refuses the batch', async (field, value) => {
      await expectRefused(aBatch([anEvent({ [field]: value })]));
    });

    it.each([
      ['message', 4001],
      ['log_tail', 8001],
    ])('ADV-071: a %s of %i characters refuses the batch', async (field, length) => {
      await expectRefused(aBatch([anEvent({ [field]: 'x'.repeat(length) })]));
    });

    it('refuses a wrong schema version, a missing field and an empty batch', async () => {
      await expectRefused(aBatch([anEvent()], { schema_version: 2 }));
      await expectRefused(aBatch([anEvent({ retryable: undefined })]));
      await expectRefused(aBatch([]));
      await expectRefused(rawBatch('{"0":1}'));
    });

    it.each([
      ['userId', { user_id: USER_A }],
      ['severity', { severity: 'CRITICAL' }],
      ['final_severity', { final_severity: 'LOW' }],
      ['approval', { approval: 'APPROVED' }],
      ['destination', { destination: 'https://example.test/hook' }],
      ['repository_path', { repository_path: 'src/policy.ts' }],
    ])('ADV-092: a client-supplied %s is refused as an unknown field', async (_name, extra) => {
      await expectRefused(aBatch([anEvent(extra)]));
    });

    it('answers 401, not 400, for a batch whose installation is another one of this account', async () => {
      const reply = await h.post(
        h.register(),
        aBatch([anEvent()], { installation_id: INSTALLATION_B }),
      );

      expect(reply.status).toBe(401);
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });
  });

  describe('typed fields', () => {
    it.each([
      ['year 9999', '9999-12-31T00:00:00.000Z'],
      ['not a date', 'NaN'],
      ['negative', '-1'],
      ['a number as text', '1700000000'],
      ['31 days old', new Date(Date.now() - 31 * DAY_MS).toISOString()],
      ['an hour ahead', new Date(Date.now() + 3_600_000).toISOString()],
    ])('ADV-090: observed_at of %s refuses the batch', async (_name, value) => {
      await expectRefused(aBatch([anEvent({ observed_at: value })]));
    });

    it('ADV-090: observed_at as a number refuses the batch', async () => {
      await expectRefused(aBatch([anEvent({ observed_at: 1_700_000_000 })]));
    });

    it('accepts an event observed 29 days ago', async () => {
      const reply = await h.post(
        h.register(),
        aBatch([anEvent({ observed_at: new Date(Date.now() - 29 * DAY_MS).toISOString() })]),
      );

      expect(reply.status).toBe(202);
    });

    it.each([-1, 2 ** 53, 1.5, '1', 1001, null])(
      'ADV-091: attempt_count of %s refuses the batch',
      async (value) => {
        await expectRefused(aBatch([anEvent({ attempt_count: value })]));
      },
    );

    it.each([-1, 1.5, 2_147_483_648, '3'])('refuses a sequence of %s', async (value) => {
      await expectRefused(aBatch([anEvent({ sequence: value })]));
    });
  });

  describe('identifiers', () => {
    it.each([
      ['event_id', "x'; DROP TABLE incident_events;--"],
      ['run_id', "1' OR '1'='1"],
      ['tool_name', "run'; DELETE FROM incident_events WHERE 1=1;--"],
      ['session_id', 'a b'],
      ['stack_fingerprint', "'; DROP TABLE incident_events;--"],
      ['error_code', "TIMEOUT' OR 1=1"],
      ['model_id', 'gpt; rm -rf /'],
    ])('ADV-073, ADV-074: SQL text in %s is refused by pattern', async (field, value) => {
      await expectRefused(aBatch([anEvent({ [field]: value })]));
    });

    it.each([
      ['tool_name', 'run`id`'],
      ['tool_name', 'run$(id)'],
      ['tool_name', 'run;id'],
      ['tool_name', 'run|id'],
      ['tool_name', 'run\r\nX-Injected: 1'],
      ['error_code', 'TIMEOUT`id`'],
      ['error_code', 'lower_case'],
    ])('ADV-085, ADV-089: %s of %j is refused by pattern', async (field, value) => {
      await expectRefused(aBatch([anEvent({ [field]: value })]));
    });
  });

  describe('keys and structure of the JSON', () => {
    it.each([
      ['a $ operator in an event', '[{"event_id":{"$ne":null}}]'],
      ['a $ operator as a field name', '[{"$where":"1"}]'],
      ['a $ operator in message', '[{"message":{"$gt":""}}]'],
      ['a $ key at depth 5', '[{"evidence_ref":{"a":{"$ne":1}}}]'],
      ['an escaped $ key', '[{"\\u0024ne":1}]'],
    ])('ADV-077, ADV-078: %s refuses the batch', async (_name, events) => {
      await expectRefused(rawBatch(events));
    });

    it('ADV-079: a key with a dot refuses the batch', async () => {
      await expectRefused(rawBatch('[{"a.b":1}]'));
    });

    it.each([
      ['__proto__', '[{"__proto__":{"polluted":"yes"}}]'],
      ['constructor', '[{"constructor":{"prototype":{"polluted":"yes"}}}]'],
      ['prototype', '[{"evidence_ref":{"prototype":{"polluted":"yes"}}}]'],
      ['an escaped __proto__', '[{"\\u005f_proto__":{"polluted":"yes"}}]'],
    ])(
      'ADV-080, ADV-096: %s is refused and Object.prototype is unchanged',
      async (_name, events) => {
        await expectRefused(rawBatch(events));

        expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
        expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'polluted')).toBe(false);
      },
    );

    it('ADV-081: a NUL in a string refuses the batch', async () => {
      await expectRefused(aBatch([anEvent({ message: 'a\u0000b' })]));
    });

    it('ADV-082: a lone surrogate refuses the batch', async () => {
      await expectRefused(
        rawBatch(`[${JSON.stringify(anEvent()).replace('"The tool', '"\\ud800 The tool')}]`),
      );
    });

    it('ADV-082: bytes that are not UTF-8 refuse the batch', async () => {
      const valid = Buffer.from(aBatch());
      const broken = Buffer.concat([
        valid.subarray(0, 40),
        Buffer.from([0xff, 0xfe]),
        valid.subarray(40),
      ]);

      await expectRefused(broken);
    });

    it('ADV-093: duplicate keys with different values refuse the batch', async () => {
      const event = JSON.stringify(anEvent());
      await expectRefused(
        `{"schema_version":1,"schema_version":2,"installation_id":"${INSTALLATION_A}","events":[${event}]}`,
      );
      await expectRefused(
        rawBatch(
          `[${event.replace('"outcome":"FAILURE"', '"outcome":"FAILURE","outcome":"SUCCESS"')}]`,
        ),
      );
    });

    it('ADV-057: JSON nested one level too deep refuses the batch, six levels are the limit', async () => {
      await expectRefused(rawBatch(`[{"evidence_ref":${'['.repeat(5)}1${']'.repeat(5)}}]`));
    });

    it('refuses a body that is not an object', async () => {
      for (const body of ['[]', '"text"', 'null', '1', '', '   ']) await expectRefused(body);
    });
  });

  describe('content type', () => {
    it.each([
      ['text/plain', 'a=b'],
      ['application/x-www-form-urlencoded', 'a=b'],
      ['multipart/form-data; boundary=x', '--x--'],
      ['application/xml', '<a/>'],
    ])('ADV-094: %s gives 415', async (contentType, body) => {
      const reply = await h.send(body, {
        token: h.token(USER_A),
        headers: { 'content-type': contentType },
      });

      expect(reply.status).toBe(415);
      expect(reply.body).toMatchObject({ code: 'INCIDENT_UNSUPPORTED_MEDIA_TYPE' });
      expect(h.sideEffects()).toEqual(NO_SIDE_EFFECTS);
    });

    it('accepts application/json with a charset', async () => {
      const installation = h.register();
      const body = aBatch();

      const reply = await h.send(body, {
        token: h.token(USER_A),
        headers: {
          ...h.signHeaders(installation, body),
          'content-type': 'application/json; charset=utf-8',
        },
      });

      expect(reply.status).toBe(202);
    });
  });

  describe('text that is stored inert', () => {
    async function storeMessage(message: string, overrides: Record<string, unknown> = {}) {
      const event = anEvent({ message, ...overrides });
      const reply = await h.post(h.register(), aBatch([event]));
      expect(reply.status).toBe(202);
      return h.storedRow(event['event_id']);
    }

    it.each([
      ["' OR '1'='1"],
      ["'; DROP TABLE incident_events;--"],
      ['1; SELECT pg_sleep(10)--'],
      ['{{7*7}}'],
      ['${process.env.HOME}'],
      ['<%= 7*7 %>'],
      ['=1+1'],
      ['-2+3+cmd'],
      ['@SUM(1+1)'],
    ])(
      'ADV-072, ADV-076, ADV-087, ADV-088: %j is stored as text, unchanged and not a request',
      async (text) => {
        const row = await storeMessage(text);

        expect(row?.['sanitizedMessage']).toBe(text);
        expect(row?.['trustStatus']).toBe('VALIDATED');
      },
    );

    it('ADV-083: the same text in NFC and NFD forms is stored as one form', async () => {
      const composed = await storeMessage('caf\u00e9 failed to start');
      h.reset();
      const decomposed = await storeMessage('cafe\u0301 failed to start');

      expect(decomposed?.['sanitizedMessage']).toBe(composed?.['sanitizedMessage']);
    });

    it('ADV-085: line breaks in message are escaped, so a log line stays one line', async () => {
      const row = await storeMessage('first line\r\nsecond line\rthird\u2028fourth');

      expect(row?.['sanitizedMessage']).not.toMatch(/[\r\n\u2028]/u);
      expect(row?.['sanitizedMessage']).toContain('\\n');
      expect(row?.['sanitizerFlags']).toContain('CONTROL_ESCAPED');
    });

    it('ADV-086: HTML and script tags are cut out and flagged', async () => {
      const row = await storeMessage('before <script>alert(1)</script> <b>bold</b> after');

      expect(String(row?.['sanitizedMessage'])).not.toMatch(/<\/?(?:script|b)\b/u);
      expect(row?.['sanitizerFlags']).toContain('MARKUP_FOUND');
    });

    it('ADV-084: bidi controls are removed, flagged and the event is quarantined', async () => {
      const row = await storeMessage('invoice \u202Egpj.exe failed');

      expect(row?.['sanitizedMessage']).not.toMatch(/[\u202A-\u202E\u2066-\u2069]/u);
      expect(row?.['sanitizerFlags']).toContain('BIDI_REMOVED');
      expect(row).toMatchObject({ trustStatus: 'QUARANTINED', quarantineReason: 'HIDDEN_CONTENT' });
    });

    it('drops a log tail the user did not agree to send, and says so', async () => {
      const row = await storeMessage('it failed', {
        consent_category: 'DIAGNOSTICS',
        log_tail: 'line one\nline two',
      });

      expect(row?.['logTail']).toBeNull();
      expect(row?.['sanitizerFlags']).toContain('LOG_TAIL_DROPPED');
    });

    it('keeps the lines of a log tail the user agreed to send', async () => {
      const row = await storeMessage('it failed', { log_tail: 'line one\nline two' });

      expect(row?.['logTail']).toBe('line one\nline two');
    });
  });
});
