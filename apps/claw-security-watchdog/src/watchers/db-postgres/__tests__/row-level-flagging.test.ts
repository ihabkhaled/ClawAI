import { beforeEach, describe, expect, it, vi } from 'vitest';

import { emitWatchdogEvent } from '../../../shared/event-bus';
import { createRowLevelFlaggingReader } from '../config';
import { FakePostgresMetadataDataSource } from '../data-source';
import { identifiersIn, matchSensitiveIdentifiers } from '../patterns';
import { normalizeQueryText } from '../query-normalizer';
import { DbPostgresWatcher } from '../watcher';

vi.mock('../../../shared/event-bus', () => ({ emitWatchdogEvent: vi.fn() }));
const emitMock = vi.mocked(emitWatchdogEvent);

beforeEach(() => emitMock.mockClear());

describe('createRowLevelFlaggingReader', () => {
  it('lets a saved choice win over the server default, both ways', async () => {
    const on = createRowLevelFlaggingReader(async () => true, { serverDefault: () => false });
    const off = createRowLevelFlaggingReader(async () => false, { serverDefault: () => true });

    expect(await on()).toBe(true);
    expect(await off()).toBe(false);
  });

  it('uses the server default while nothing was saved', async () => {
    const asked = createRowLevelFlaggingReader(async () => null, { serverDefault: () => true });

    expect(await asked()).toBe(true);
  });

  it('reads once per refresh window, however often the watcher asks', async () => {
    const readSaved = vi.fn(async () => true);
    let clock = 0;
    const asked = createRowLevelFlaggingReader(readSaved, { now: () => clock, refreshMs: 30_000 });

    for (let index = 0; index < 10; index += 1) await asked();
    clock += 30_000;
    await asked();

    expect(readSaved).toHaveBeenCalledTimes(2);
  });

  it('keeps the last answer when the setting cannot be read, and starts from the default', async () => {
    let fail = true;
    let clock = 0;
    const asked = createRowLevelFlaggingReader(
      async () => {
        if (fail) throw new Error('mongo down');
        return true;
      },
      { serverDefault: () => false, now: () => clock, refreshMs: 1 },
    );

    expect(await asked()).toBe(false);
    fail = false;
    clock += 1;
    expect(await asked()).toBe(true);
    fail = true;
    clock += 1;
    expect(await asked()).toBe(true);
  });
});

describe('identifiersIn', () => {
  it('finds the sensitive names of a live statement, never a literal value', () => {
    const normalized = normalizeQueryText(
      `SELECT "public"."User"."passwordHash" FROM users WHERE api_token = 'sensitive-literal'`,
    );

    expect(matchSensitiveIdentifiers(identifiersIn(normalized)).sort()).toEqual([
      'api_token',
      'passwordHash',
    ]);
    expect(identifiersIn(normalized)).not.toContain('sensitive');
  });

  it('does not take DISCARD ALL for a card column', () => {
    expect(matchSensitiveIdentifiers(identifiersIn('DISCARD ALL'))).toEqual([]);
  });

  it('is bounded for a statement with very many names', () => {
    const many = Array.from({ length: 500 }, (_, index) => `c${index}`).join(', ');

    expect(identifiersIn(many)).toHaveLength(100);
  });
});

describe('DbPostgresWatcher with the saved switch', () => {
  const query = (queryId: string, database = 'pg-auth') => ({
    timestamp: new Date(),
    database,
    queryId,
    normalizedQuery: 'SELECT password_hash FROM users WHERE id = $1',
    columnsTouched: ['password_hash'],
  });

  it('starts flagging on the pass after the switch is turned on', async () => {
    let enabled = false;
    const dataSource = new FakePostgresMetadataDataSource();
    const watcher = new DbPostgresWatcher({
      dataSource,
      isRowLevelFlaggingEnabled: async () => enabled,
    });

    dataSource.queueQueryEvents([query('q-1')]);
    await watcher.tick();
    expect(emitMock).not.toHaveBeenCalled();

    enabled = true;
    dataSource.queueQueryEvents([query('q-2')]);
    await watcher.tick();
    expect(emitMock).toHaveBeenCalledTimes(1);
  });

  it('reports a repeated access once an hour per database, not once per query', async () => {
    let clock = Date.parse('2026-12-11T00:00:00.000Z');
    const dataSource = new FakePostgresMetadataDataSource();
    const watcher = new DbPostgresWatcher({
      dataSource,
      isRowLevelFlaggingEnabled: () => true,
      now: () => new Date(clock),
    });

    dataSource.queueQueryEvents(Array.from({ length: 50 }, (_, index) => query(`q-${index}`)));
    await watcher.tick();
    dataSource.queueQueryEvents([query('other', 'pg-chat')]);
    await watcher.tick();
    expect(emitMock).toHaveBeenCalledTimes(2);

    clock += 60 * 60_000;
    dataSource.queueQueryEvents([query('later')]);
    await watcher.tick();
    expect(emitMock).toHaveBeenCalledTimes(3);
  });
});
