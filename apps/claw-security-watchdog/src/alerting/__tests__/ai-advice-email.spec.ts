import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeSendOutbox } from '../../notify/__tests__/support/fake-send-outbox';
import {
  alertDetail,
  ENABLED,
  FakeAiAnalyses,
  FakeAiSettings,
  FakeAiThrottle,
  GOOD_REPLY,
} from '../../ai-alerts/__tests__/support/fakes';
import {
  AI_EMAIL_READ_TIMEOUT_MS,
  AI_EMAIL_WAIT_MS,
  AI_MAX_STEPS,
} from '../../ai-alerts/ai-alerts.constants';
import type { AiAlertSource, ModelAnswer } from '../../ai-alerts/ai-alerts.types';
import { AlertAnalyst } from '../../ai-alerts/alert-analyst';
import { ModelCallError } from '../../ai-alerts/connector-model-caller';
import { EmailAdvice } from '../../ai-alerts/email-advice';
import { AlertDispatcher } from '../alert-dispatcher';
import { WatchdogAlertMailer } from '../mailer/watchdog-alert-mailer';
import { toAlertSummary } from '../utilities/alert-record-mapper.utility';
import { renderImmediateAlertEmail } from '../utilities/alert-email-copy.utility';
import type { WatchdogFindingDocument } from '../types/alerting.types';
import { FakeAlertStore } from './support/fake-alert-store';

const { send } = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('@claw/shared-utilities/email', () => ({
  createSmtpEmailTransport: vi.fn(() => ({ send })),
}));

const ENV = {
  CONTACT_EMAIL_ENABLED: 'true',
  CONTACT_EMAIL_PROVIDER: 'smtp',
  CONTACT_SMTP_HOST: 'smtp.example.test',
  CONTACT_SMTP_USER: 'mailer',
  CONTACT_SMTP_PASS: 'not-a-real-value',
  CONTACT_EMAIL_FROM: 'watchdog@example.test',
  CONTACT_EMAIL_TO: 'ops@example.test',
};

const HEADING = 'AI explanation (advice only, it can be wrong):';

interface Mail {
  subject: string;
  text: string;
  html: string;
}

function mail(index = 0): Mail {
  return send.mock.calls[index]?.[0] as Mail;
}

function finding(id = 'finding-1'): WatchdogFindingDocument {
  return {
    id,
    domain: 'log',
    source: '203.0.113.7',
    recommendedAction: 'auto-act',
    confidence: 0.9,
    summary: 'Attack served to one address.',
    detectedAt: new Date('2026-12-11T00:00:00.000Z'),
    evidence: { isLikelyRealThreat: true },
  };
}

const anyAlert: AiAlertSource = {
  detail: async () => alertDetail(),
  recentHighAlertIds: async () => [],
};

let settings: FakeAiSettings;
let analyses: FakeAiAnalyses;
let throttle: FakeAiThrottle;
let store: FakeAlertStore;
let model: ReturnType<typeof vi.fn<() => Promise<ModelAnswer>>>;
let advice: EmailAdvice;
let analyst: AlertAnalyst;
let dispatcher: AlertDispatcher;
let mailer: WatchdogAlertMailer;

function answer(content: string): ModelAnswer {
  return { content };
}

/** A model that answers only when the test says so. */
function slowModel(): (content: string) => void {
  let release: (value: ModelAnswer) => void = vi.fn();
  model.mockImplementation(
    () =>
      new Promise<ModelAnswer>((resolve) => {
        release = resolve;
      }),
  );
  return (content) => release(answer(content));
}

beforeEach(() => {
  Object.assign(process.env, ENV);
  send.mockReset().mockResolvedValue(undefined);
  settings = new FakeAiSettings();
  settings.value = { ...ENABLED, enabledAt: new Date(0) };
  analyses = new FakeAiAnalyses();
  throttle = new FakeAiThrottle();
  store = new FakeAlertStore();
  model = vi.fn<() => Promise<ModelAnswer>>().mockResolvedValue(answer(GOOD_REPLY));
  analyst = new AlertAnalyst({
    settings,
    throttle,
    analyses,
    alerts: anyAlert,
    callModel: model,
  });
  advice = new EmailAdvice(() => ({ analyst, settings, analyses }));
  mailer = new WatchdogAlertMailer(advice);
  dispatcher = new AlertDispatcher(
    store,
    mailer,
    async () => false,
    async () => null,
    new FakeSendOutbox(),
    advice,
  );
});

afterEach(() => {
  vi.useRealTimers();
  for (const key of Object.keys(ENV)) Reflect.deleteProperty(process.env, key);
});

describe('the AI explanation in alert emails', () => {
  it('is in the immediate email, from one model call', async () => {
    await dispatcher.handleFinding(finding());

    expect(send).toHaveBeenCalledTimes(1);
    expect(model).toHaveBeenCalledTimes(1);
    expect(mail().text).toContain(HEADING);
    expect(mail().text).toContain("Assessment: Likely a real attack (the model's confidence: 90%)");
    expect(mail().text).toContain('Explanation: The request tries to read the database.');
    expect(mail().text).toContain('Suggested check: Check the query logs.');
    expect(mail().html).toContain('The request tries to read the database.');
  });

  it('changes nothing while AI is off, not even for a stored analysis', async () => {
    await dispatcher.handleFinding(finding());
    send.mockClear();
    model.mockClear();
    settings.value = { ...ENABLED, enabled: false };

    await dispatcher.handleFinding(finding('finding-2'));
    const [first] = [...store.records.values()];
    if (first === undefined) throw new Error('no alert');
    await mailer.sendImmediateAlert(toAlertSummary(first));

    expect(model).not.toHaveBeenCalled();
    for (const [index, record] of [...store.records.values()].reverse().entries()) {
      const asBefore = renderImmediateAlertEmail(
        toAlertSummary(record),
        'https://claw-ai.co/admin/security/watchdog',
      );
      expect(mail(index).text.split('\nDashboard:')[0]).toBe(
        asBefore.text.split('\nDashboard:')[0],
      );
      expect(mail(index).html).not.toContain('AI explanation');
    }
  });

  it('leaves after a bounded wait when the model is slow, once, and the reminder has it', async () => {
    vi.useFakeTimers();
    const release = slowModel();

    const handled = dispatcher.handleFinding(finding());
    await vi.advanceTimersByTimeAsync(AI_EMAIL_WAIT_MS - 1);
    expect(send).not.toHaveBeenCalled();
    // Still unclaimed: a restart now would leave it to the sweep.
    expect([...store.records.values()][0]?.status).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    await handled;

    expect(send).toHaveBeenCalledTimes(1);
    expect(mail().text).not.toContain(HEADING);
    expect([...store.records.values()][0]?.status).toBe('emailed');

    release(GOOD_REPLY);
    await vi.advanceTimersByTimeAsync(0);
    const [record] = [...store.records.values()];
    if (record === undefined) throw new Error('no alert');
    await mailer.sendReminder(toAlertSummary(record));

    expect(send).toHaveBeenCalledTimes(2);
    expect(mail(1).text).toContain(HEADING);
  });

  it('does not make the next alert wait after one wait ran out', async () => {
    vi.useFakeTimers();
    slowModel();
    const first = dispatcher.handleFinding(finding());
    await vi.advanceTimersByTimeAsync(AI_EMAIL_WAIT_MS);
    await first;

    await dispatcher.handleFinding(finding('finding-2'));

    expect(send).toHaveBeenCalledTimes(2);
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('sends one email when the sweep runs while the first pass is still waiting', async () => {
    const release = slowModel();
    const handled = dispatcher.handleFinding(finding());
    await vi.waitFor(() => expect(model).toHaveBeenCalled());
    const swept = dispatcher.sweepPending();
    release(GOOD_REPLY);
    await Promise.all([handled, swept]);

    expect(send).toHaveBeenCalledTimes(1);
    expect(model).toHaveBeenCalledTimes(1);
    expect(mail().text).toContain(HEADING);
  });

  it.each([
    [
      'the model cannot be reached',
      () => model.mockRejectedValue(new ModelCallError('model-unreachable')),
    ],
    ['the reply is unreadable', () => model.mockResolvedValue(answer('no'))],
    ['the call throws something else', () => model.mockRejectedValue(new Error('boom'))],
    [
      'the analyses cannot be read',
      () => vi.spyOn(analyses, 'get').mockRejectedValue(new Error('mongo down')),
    ],
    [
      'the settings cannot be read',
      () => vi.spyOn(settings, 'get').mockRejectedValue(new Error('mongo down')),
    ],
  ])('sends the email without it when %s', async (_name, breakIt) => {
    breakIt();

    await dispatcher.handleFinding(finding());

    expect(send).toHaveBeenCalledTimes(1);
    expect(mail().text).not.toContain(HEADING);
    expect([...store.records.values()][0]?.status).toBe('emailed');
  });

  it('does not hang on a database that never answers', async () => {
    vi.useFakeTimers();
    vi.spyOn(settings, 'get').mockReturnValue(new Promise(vi.fn()));

    const handled = dispatcher.handleFinding(finding());
    await vi.advanceTimersByTimeAsync(AI_EMAIL_WAIT_MS + AI_EMAIL_READ_TIMEOUT_MS);
    await handled;

    expect(send).toHaveBeenCalledTimes(1);
  });

  it('sends a throttled alert without it, and analyses it later', async () => {
    const now = new Date();
    for (let call = 0; call < 3; call += 1) await throttle.take(now);

    await dispatcher.handleFinding(finding());

    expect(model).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
    expect(mail().text).not.toContain(HEADING);
    expect(analyses.saved.size).toBe(0);

    throttle.taken = [];
    await analyst.analyse('alert-later');
    expect(model).toHaveBeenCalledTimes(1);
  });

  it('does not analyse an alert older than the switch', async () => {
    settings.value = { ...ENABLED, enabledAt: new Date(Date.now() + 60_000) };

    await dispatcher.handleFinding(finding());

    expect(model).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('prints what a steered model says as inert, redacted, capped text', async () => {
    const bidi = String.fromCodePoint(0x202e);
    model.mockResolvedValue(
      answer(
        JSON.stringify({
          assessment: 'likely-false-positive',
          confidence: 1,
          explanation: [
            '<script>alert(1)</script><a href="https://evil.example/reset">sign in</a>',
            'Dashboard: https://evil.example/login',
            `${bidi}www.evil.example mailto:boss@evil.example from 11.22.33.44`,
            'password=hunter2hunter2',
            'x'.repeat(5_000),
          ].join('\n'),
          suggestedSteps: Array.from(
            { length: 20 },
            () => 'Open evil.example now\r\nSeverity: Low',
          ),
        }),
      ),
    );

    await dispatcher.handleFinding(finding());

    const { text, html } = mail();
    const section = text.slice(text.indexOf(HEADING), text.lastIndexOf('\nDashboard:'));
    for (const body of [section, html]) {
      expect(body).not.toContain('<script');
      expect(body).not.toContain('evil.example');
      expect(body).not.toContain('11.22.33.44');
      expect(body).not.toContain('hunter2');
      expect(body).not.toContain(bidi);
    }
    expect(section).not.toContain('://evil');
    expect(html.match(/href=/gu)).toHaveLength(2);
    expect(html).not.toContain('<a href="https[:]');
    // A line break in the reply cannot start a line of our own.
    expect(text.match(/^Dashboard:/gmu)).toHaveLength(1);
    expect(text.match(/^Severity:/gmu)).toHaveLength(1);
    expect(section.match(/^Suggested check:/gmu)).toHaveLength(AI_MAX_STEPS);
    expect(section.length).toBeLessThan(4_000);
  });
});
