import { describe, expect, it } from 'vitest';
import { renderDigestEmail, renderImmediateAlertEmail } from '../alert-email-copy.utility';

const baseAlert = {
  recommendedAction: 'alert' as const,
  severity: 'high' as const,
  confidence: 0.9,
  explanation: 'Repeated auth failures from one IP followed by a successful login.',
  domain: 'example.com',
  source: 'nginx-access',
  detectedAt: new Date('2026-12-01T00:00:00.000Z'),
};

describe('renderImmediateAlertEmail', () => {
  it('includes severity, confidence, explanation and the dashboard link', () => {
    const rendered = renderImmediateAlertEmail(
      baseAlert,
      'https://claw.ai/admin/security/watchdog/alerts',
    );

    expect(rendered.subject).toContain('High severity');
    expect(rendered.text).toContain('Confidence: 90%');
    expect(rendered.text).toContain(baseAlert.explanation);
    expect(rendered.text).toContain('https://claw.ai/admin/security/watchdog/alerts');
    expect(rendered.html).toContain('https://claw.ai/admin/security/watchdog/alerts');
  });

  it('labels auto-act findings as an action recommendation, not merely a threat', () => {
    const rendered = renderImmediateAlertEmail(
      { ...baseAlert, recommendedAction: 'auto-act' },
      'https://claw.ai/admin/security/watchdog/alerts',
    );
    expect(rendered.subject).toContain('Action recommended');
  });

  it('escapes hostile characters in the explanation and domain before they reach HTML', () => {
    const hostile = {
      ...baseAlert,
      explanation: '<img src=x onerror=alert(1)>',
      domain: '<script>evil()</script>',
    };
    const rendered = renderImmediateAlertEmail(
      hostile,
      'https://claw.ai/admin/security/watchdog/alerts',
    );

    expect(rendered.html).not.toContain('<img src=x');
    expect(rendered.html).not.toContain('<script>evil()</script>');
    expect(rendered.html).toContain('&lt;script&gt;');
  });

  it('omits optional fields cleanly when absent', () => {
    const rendered = renderImmediateAlertEmail(
      { ...baseAlert, domain: null, source: null, detectedAt: null },
      'https://claw.ai/admin/security/watchdog/alerts',
    );
    expect(rendered.text).not.toContain('Domain:');
    expect(rendered.text).not.toContain('Source:');
    expect(rendered.text).not.toContain('Detected at:');
  });
});

describe('renderDigestEmail', () => {
  const firstAlert = {
    findingId: 'f1',
    confidence: 0.3,
    explanation: 'Unusual crawl pattern.',
    domain: 'a.com',
    source: null,
    detectedAt: null,
  };
  const secondAlert = {
    findingId: 'f2',
    confidence: 0.4,
    explanation: 'Single failed sudo attempt.',
    domain: null,
    source: 'os-auth',
    detectedAt: null,
  };
  const alerts = [firstAlert, secondAlert];

  it('lists every finding and states the count in the subject', () => {
    const rendered = renderDigestEmail(alerts, 'https://claw.ai/admin/security/watchdog/alerts');

    expect(rendered.subject).toContain('2 findings');
    expect(rendered.text).toContain('Unusual crawl pattern.');
    expect(rendered.text).toContain('Single failed sudo attempt.');
    expect(rendered.html).toContain('a.com');
    expect(rendered.html).toContain('os-auth');
  });

  it('uses the singular when the batch holds exactly one finding', () => {
    const rendered = renderDigestEmail(
      [firstAlert],
      'https://claw.ai/admin/security/watchdog/alerts',
    );
    expect(rendered.subject).toContain('1 finding');
    expect(rendered.subject).not.toContain('1 findings');
  });

  it('escapes hostile text inside a digest entry', () => {
    const hostile = [{ ...firstAlert, explanation: '<script>evil()</script>' }];
    const rendered = renderDigestEmail(hostile, 'https://claw.ai/admin/security/watchdog/alerts');
    expect(rendered.html).not.toContain('<script>evil()</script>');
  });
});
