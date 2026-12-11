import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { redactText } from '../../explorer/export-redact';
import { loadKnownSecrets } from '../secrets/secret-leak.config';
import { SecretLeakDetector } from '../secrets/secret-leak.detector';
import { findSecretShapes, maskSecretShapes, SECRET_SHAPES } from '../secrets/secret-shapes';
import { scanPublicResponses } from '../secrets/response-scan';
import { NOW, VISITOR } from './fixtures';

// Every key-shaped value is built here at run time, so the repository never holds one.
const filler = (length: number): string => 'Ab3'.repeat(100).slice(0, length);
const SAMPLES: Readonly<Record<string, string>> = {
  'clawai-ops-token': ['claw', 'ops', filler(40)].join('_'),
  'clawai-runner-token': ['clwr', filler(40)].join('_'),
  'anthropic-api-key': ['sk', 'ant', filler(40)].join('-'),
  'openai-api-key': ['sk', filler(48)].join('-'),
  'google-api-key': `AI${'za'}${filler(35)}`,
  'github-token': ['ghp', filler(36)].join('_'),
  'aws-access-key': `AK${'IA'}${'Q7'.repeat(8)}`,
  'slack-token': ['xoxb', '1234567890', filler(24)].join('-'),
  'private-key': `-----BEGIN ${'PRIVATE'} KEY-----`,
};
const NONE = { signingSecret: null, literals: [] };
const SIGNING = filler(48);

function sessionToken(secret: string): string {
  const part = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part({ alg: 'HS256' })}.${part({ sub: 'u1' })}`;
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`;
}

describe('secret shapes', () => {
  it('has a sample for every shape', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual(SECRET_SHAPES.map((shape) => shape.id).sort());
  });

  it.each(Object.entries(SAMPLES))('finds a %s inside a log line', (id, sample) => {
    const found = findSecretShapes(`error: value=${sample} rejected`, NONE);
    expect(found.map((match) => match.id)).toContain(id);
  });

  it.each(Object.entries(SAMPLES))('masks a %s', (_id, sample) => {
    expect(maskSecretShapes(`before ${sample} after`, '[x]')).not.toContain(sample);
  });

  it.each([
    'GET /en/pricing HTTP/1.1',
    'task-sk-1234',
    'risk-assessment-of-the-whole-platform-architecture-and-more',
    ['claw', 'ops', 'short'].join('_'),
    'the AKIA prefix alone',
  ])('ignores ordinary text: %s', (text) => {
    expect(findSecretShapes(text, NONE)).toEqual([]);
  });

  it('recognises a sign-in token only when our secret signed it', () => {
    const known = { signingSecret: SIGNING, literals: [] };
    expect(findSecretShapes(`?t=${sessionToken(SIGNING)}`, known)).toMatchObject([
      { id: 'clawai-session-token', verified: true },
    ]);
    expect(findSecretShapes(`?t=${sessionToken(filler(47))}`, known)).toEqual([]);
  });

  it('recognises a literal server secret', () => {
    const known = loadKnownSecrets({ INTER_SERVICE_AUTH_TOKEN: SIGNING, CONTACT_SMTP_PASS: 'abc' });
    expect(known.literals).toEqual([SIGNING]);
    expect(findSecretShapes(`token ${SIGNING}`, known)).toMatchObject([
      { id: 'clawai-server-secret', verified: true },
    ]);
  });

  it('stays quick on a hostile line', () => {
    const hostile = `${'sk-'.repeat(20_000)}${'eyJ'.repeat(20_000)}`;
    const started = performance.now();
    findSecretShapes(hostile, { signingSecret: SIGNING, literals: [] });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  it('is masked in exported text', () => {
    const sample = SAMPLES['github-token'] ?? '';
    expect(redactText(`found ${sample} here`)).not.toContain(sample);
  });
});

describe('SecretLeakDetector', () => {
  const sample = SAMPLES['github-token'] ?? '';
  const appLog = { type: 'app' as const, where: '/logs/app.log' };

  it('reports the shape and the place, never the value', () => {
    const [finding] = new SecretLeakDetector(NONE).observe(`key=${sample}`, appLog, NOW);
    expect(finding).toMatchObject({
      kind: 'secret-leaked',
      severity: 'confirmed-threat',
      evidence: { shape: 'github-token', where: '/logs/app.log' },
    });
    expect(JSON.stringify(finding)).not.toContain(sample);
  });

  it('only warns about a shape a stranger could have typed into a request', () => {
    const place = { type: 'nginx-access' as const, where: '/logs/access.log', address: VISITOR };
    const [finding] = new SecretLeakDetector(NONE).observe(`GET /?k=${sample}`, place, NOW);
    expect(finding?.severity).toBe('suspicious');
  });

  it('reports one shape in one place once per six hours', () => {
    const detector = new SecretLeakDetector(NONE);
    expect(detector.observe(sample, appLog, NOW)).toHaveLength(1);
    expect(detector.observe(sample, appLog, NOW + 3_600_000)).toHaveLength(0);
    expect(detector.observe(sample, appLog, NOW + 7 * 3_600_000)).toHaveLength(1);
  });
});

describe('scanPublicResponses', () => {
  it('reads the pages and their scripts and finds a key built into one', async () => {
    const sample = SAMPLES['google-api-key'] ?? '';
    const pages = new Map([
      ['https://edge.test/en', '<script src="/_next/static/chunks/app.js"></script>'],
      ['https://edge.test/_next/static/chunks/app.js', `var k="${sample}"`],
    ]);
    const result = await scanPublicResponses(
      'https://edge.test/',
      new SecretLeakDetector(NONE),
      NOW,
      async (url) => pages.get(url) ?? null,
    );
    expect(result.checked).toBe(2);
    expect(result.findings).toMatchObject([
      { severity: 'confirmed-threat', evidence: { where: '/_next/static/chunks/app.js' } },
    ]);
    expect(JSON.stringify(result)).not.toContain(sample);
  });

  it('says it checked nothing when the edge cannot be reached', async () => {
    const result = await scanPublicResponses(
      'https://edge.test',
      new SecretLeakDetector(NONE),
      NOW,
      async () => null,
    );
    expect(result).toEqual({ checked: 0, findings: [] });
  });
});
