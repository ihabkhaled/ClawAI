import { beforeEach, describe, expect, it } from 'vitest';

import type { CallModel, ModelCall } from '../ai-alerts.types';
import { AlertAnalyst } from '../alert-analyst';
import { ModelCallError } from '../connector-model-caller';
import {
  ALERT_ID,
  ENABLED,
  FakeAiAlerts,
  FakeAiAnalyses,
  FakeAiSettings,
  FakeAiThrottle,
  GOOD_REPLY,
} from './support/fakes';

const ids = (count: number): string[] => Array.from({ length: count }, (_u, i) => `alert-${i}`);

describe('AlertAnalyst', () => {
  let settings: FakeAiSettings;
  let throttle: FakeAiThrottle;
  let analyses: FakeAiAnalyses;
  let alerts: FakeAiAlerts;
  let calls: ModelCall[];
  let answer: CallModel;
  let clock: number;

  const later = (milliseconds: number): void => {
    clock += milliseconds;
  };

  const analyst = (): AlertAnalyst =>
    new AlertAnalyst({
      settings,
      throttle,
      analyses,
      alerts,
      now: () => new Date(clock),
      callModel: (call) => {
        calls.push(call);
        return answer(call);
      },
    });

  beforeEach(() => {
    settings = new FakeAiSettings();
    throttle = new FakeAiThrottle();
    analyses = new FakeAiAnalyses();
    alerts = new FakeAiAlerts();
    calls = [];
    clock = Date.parse('2026-12-11T12:00:00Z');
    answer = async () => ({ content: GOOD_REPLY });
  });

  it('stores the explanation and counts one call', async () => {
    const result = await analyst().analyse(ALERT_ID);
    expect(result).toMatchObject({ ok: true, analysis: { status: 'done' } });
    expect(throttle.taken).toHaveLength(1);
    expect(analyses.saved.get(ALERT_ID)?.verdict?.assessment).toBe('likely-real');
    expect(analyses.saved.get(ALERT_ID)?.requestedByUserId).toBeNull();
  });

  it('sends nothing while switched off', async () => {
    settings.value = { ...ENABLED, enabled: false };
    expect(await analyst().analyse(ALERT_ID)).toEqual({ ok: false, refusal: 'disabled' });
    expect(await analyst().analyseNewAlerts()).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('makes at most 3 calls a minute and picks the rest up later', async () => {
    alerts.ids = ids(4);
    const shared = analyst();
    for (const id of ids(3)) await shared.analyse(id);
    expect(await shared.analyse('alert-3')).toEqual({ ok: false, refusal: 'throttled' });
    expect(analyses.saved.has('alert-3')).toBe(false);
    expect(calls).toHaveLength(3);
    later(61_000);
    expect(await shared.analyseNewAlerts()).toBe(1);
    expect(analyses.saved.has('alert-3')).toBe(true);
  });

  it('makes at most 30 calls an hour', async () => {
    alerts.ids = ids(32);
    const shared = analyst();
    for (const [index, id] of ids(30).entries()) {
      if (index % 3 === 0) later(61_000);
      expect((await shared.analyse(id)).ok).toBe(true);
    }
    later(61_000);
    expect(await shared.analyse('alert-30')).toEqual({ ok: false, refusal: 'throttled' });
    later(3_600_000);
    expect((await shared.analyse('alert-30')).ok).toBe(true);
    expect(calls).toHaveLength(31);
  });

  it('cannot be pushed past the limit by many alerts at once', async () => {
    alerts.ids = ids(60);
    const shared = analyst();
    await Promise.all(alerts.ids.map((id) => shared.analyse(id)));
    expect(calls).toHaveLength(3);
  });

  it('counts failed calls too', async () => {
    alerts.ids = ids(4);
    answer = async () => {
      throw new ModelCallError('connector-unavailable');
    };
    const shared = analyst();
    expect(await shared.analyse('alert-0')).toMatchObject({
      ok: true,
      analysis: { status: 'failed', failure: 'connector-unavailable' },
    });
    await shared.analyse('alert-1');
    await shared.analyse('alert-2');
    expect(await shared.analyse('alert-3')).toEqual({ ok: false, refusal: 'throttled' });
    expect(calls).toHaveLength(3);
  });

  it('says when a reply cannot be read', async () => {
    answer = async () => ({ content: 'I will not answer' });
    expect(await analyst().analyse(ALERT_ID)).toMatchObject({
      ok: true,
      analysis: { status: 'failed', failure: 'unreadable-reply' },
    });
  });

  it('analyses one alert once at a time', async () => {
    const shared = analyst();
    const [first, second] = await Promise.all([shared.analyse(ALERT_ID), shared.analyse(ALERT_ID)]);
    expect([first.ok, second.ok].sort()).toEqual([false, true]);
  });

  it('never asks about one alert twice', async () => {
    const shared = analyst();
    await shared.analyse(ALERT_ID);
    await shared.analyse(ALERT_ID);
    expect(calls).toHaveLength(1);
    expect(throttle.taken).toHaveLength(1);
  });

  it('goes on to the next alert when one is already being analysed', async () => {
    alerts.ids = ['a', 'b'];
    const shared = analyst();
    const [, count] = await Promise.all([shared.analyse('a'), shared.analyseNewAlerts()]);
    expect(count).toBe(1);
    expect(analyses.saved.has('b')).toBe(true);
  });

  it('says when the alert is gone, and counts nothing', async () => {
    expect(await analyst().analyse('missing')).toEqual({ ok: false, refusal: 'alert-not-found' });
    expect(throttle.taken).toHaveLength(0);
  });

  it('by itself takes a few new alerts a minute and skips the ones done', async () => {
    alerts.ids = ['a', 'b', 'c', 'd', 'e'];
    expect(await analyst().analyseNewAlerts()).toBe(3);
    expect(await analyst().analyseNewAlerts()).toBe(0);
    later(61_000);
    expect(await analyst().analyseNewAlerts()).toBe(2);
    expect(await analyst().analyseNewAlerts()).toBe(0);
    expect(calls).toHaveLength(5);
  });
});
