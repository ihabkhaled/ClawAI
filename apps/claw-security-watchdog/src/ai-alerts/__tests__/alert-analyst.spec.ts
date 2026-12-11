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
  FakeAiUsage,
  GOOD_REPLY,
} from './support/fakes';

describe('AlertAnalyst', () => {
  let settings: FakeAiSettings;
  let usage: FakeAiUsage;
  let analyses: FakeAiAnalyses;
  let alerts: FakeAiAlerts;
  let calls: ModelCall[];
  let answer: CallModel;

  const analyst = (): AlertAnalyst =>
    new AlertAnalyst({
      settings,
      usage,
      analyses,
      alerts,
      callModel: (call) => {
        calls.push(call);
        return answer(call);
      },
    });

  beforeEach(() => {
    settings = new FakeAiSettings();
    usage = new FakeAiUsage();
    analyses = new FakeAiAnalyses();
    alerts = new FakeAiAlerts();
    calls = [];
    answer = async () => ({ content: GOOD_REPLY, inputTokens: 500, outputTokens: 100 });
  });

  it('stores the explanation and books what the call really cost', async () => {
    const result = await analyst().analyse(ALERT_ID, 'admin-1');
    expect(result).toMatchObject({ ok: true, analysis: { status: 'done', costMicroUsd: 1_000 } });
    expect(usage.usage).toEqual({ spentMicroUsd: 1_000, calls: 1 });
    expect(analyses.saved.get(ALERT_ID)?.verdict?.assessment).toBe('likely-real');
  });

  it('sends nothing while switched off', async () => {
    settings.value = { ...ENABLED, enabled: false };
    expect(await analyst().analyse(ALERT_ID, 'admin-1')).toEqual({
      ok: false,
      refusal: 'disabled',
    });
    expect(await analyst().analyseNewAlerts()).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('stops at the daily spend cap before calling', async () => {
    usage.usage = { spentMicroUsd: 495_000, calls: 4 };
    expect(await analyst().analyse(ALERT_ID, null)).toEqual({ ok: false, refusal: 'daily-cap' });
    expect(calls).toHaveLength(0);
  });

  it('stops at the daily call limit', async () => {
    usage.usage = { spentMicroUsd: 0, calls: 200 };
    expect(await analyst().analyse(ALERT_ID, null)).toEqual({ ok: false, refusal: 'daily-cap' });
  });

  it('cannot be pushed past the cap by many requests at once', async () => {
    alerts.ids = Array.from({ length: 60 }, (_unused, index) => `alert-${index}`);
    settings.value = { ...ENABLED, dailyCapUsd: 0.1 };
    answer = async () => ({ content: GOOD_REPLY, inputTokens: null, outputTokens: null });
    const shared = analyst();
    await Promise.all(alerts.ids.map((id) => shared.analyse(id, null)));
    expect(usage.usage.spentMicroUsd).toBeLessThanOrEqual(100_000);
    expect(calls.length).toBeLessThan(10);
  });

  it('analyses one alert once at a time', async () => {
    const shared = analyst();
    const [first, second] = await Promise.all([
      shared.analyse(ALERT_ID, 'a'),
      shared.analyse(ALERT_ID, 'b'),
    ]);
    expect([first.ok, second.ok].sort()).toEqual([false, true]);
  });

  it('by itself never pays for one alert twice, while an admin can ask again', async () => {
    const shared = analyst();
    await shared.analyse(ALERT_ID, null);
    await shared.analyse(ALERT_ID, null);
    expect(calls).toHaveLength(1);
    await shared.analyse(ALERT_ID, 'admin-1');
    expect(calls).toHaveLength(2);
  });

  it('goes on to the next alert when one is already being analysed', async () => {
    alerts.ids = ['a', 'b'];
    const shared = analyst();
    const [, count] = await Promise.all([
      shared.analyse('a', 'admin-1'),
      shared.analyseNewAlerts(),
    ]);
    expect(count).toBe(1);
    expect(analyses.saved.has('b')).toBe(true);
  });

  it('records a failed call without charging for it', async () => {
    answer = async () => {
      throw new ModelCallError('connector-unavailable');
    };
    const result = await analyst().analyse(ALERT_ID, 'admin-1');
    expect(result).toMatchObject({
      ok: true,
      analysis: { status: 'failed', failure: 'connector-unavailable', costMicroUsd: 0 },
    });
    expect(usage.usage.spentMicroUsd).toBe(0);
  });

  it('charges for an unreadable reply and says so', async () => {
    answer = async () => ({ content: 'I will not answer', inputTokens: 10, outputTokens: 10 });
    expect(await analyst().analyse(ALERT_ID, null)).toMatchObject({
      ok: true,
      analysis: { status: 'failed', failure: 'unreadable-reply', costMicroUsd: 60 },
    });
  });

  it('says when the alert is gone, and books nothing', async () => {
    expect(await analyst().analyse('missing', null)).toEqual({
      ok: false,
      refusal: 'alert-not-found',
    });
    expect(usage.usage.calls).toBe(0);
  });

  it('by itself takes a few new alerts a minute and skips the ones done', async () => {
    alerts.ids = ['a', 'b', 'c', 'd', 'e'];
    expect(await analyst().analyseNewAlerts()).toBe(3);
    expect(await analyst().analyseNewAlerts()).toBe(2);
    expect(await analyst().analyseNewAlerts()).toBe(0);
    expect(calls).toHaveLength(5);
  });
});
