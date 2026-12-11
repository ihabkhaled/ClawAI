import { UserRole } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  signTestAccessToken,
  TEST_JWT_SECRET,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { fakeEvent, fakeSearchReader } from '../../explorer/__tests__/support/fake-search-reader';
import { handleExport } from '../../explorer/export.routes';
import { toCef, toOcsf } from '../siem/siem-format';

beforeEach(() => {
  process.env['JWT_SECRET'] = TEST_JWT_SECRET;
});
afterEach(() => {
  delete process.env['JWT_SECRET'];
});

const request = fakeEvent({
  id: 'e-1',
  source: '203.0.113.9',
  kind: 'attack-signature',
  severity: 'critical',
  summary: 'Path traversal',
  evidence: {
    evidence: { method: 'GET', path: '/a?x=1', userAgent: 'tool/1' },
  },
});

describe('CEF', () => {
  it('writes one line per event', () => {
    const [line] = toCef([request]).split('\n');
    expect(line).toMatch(
      /^CEF:0\|ClawAI\|Security Watchdog\|1\|attack-signature\|Path traversal\|10\|/,
    );
    expect(line).toContain('src=203.0.113.9');
    expect(line).toContain('request=/a?x\\=1');
    expect(line).toContain(`rt=${Date.parse(request.detectedAt)}`);
  });

  it('cannot be broken or forged by attacker text', () => {
    const hostile = fakeEvent({
      summary: 'a|b\\c\r\nCEF:0|Fake|x|1|y|z|0| src=198.51.100.1\u0000\u2028',
      source: 'host name | x=1',
    });
    const output = toCef([hostile, hostile]);
    expect(output.split('\n')).toHaveLength(3);
    expect(output).not.toContain('\r');
    expect(output).not.toContain('\u2028');
    // The pipe in the header is escaped, and the injected key is only text.
    expect(output).toContain('a\\|b\\\\c');
    expect(output).toContain('src\\=198.51.100.1');
    expect(output).toContain('cs1=host name | x\\=1');
  });
});

describe('OCSF', () => {
  it('is a list of Detection Findings', () => {
    const [finding] = JSON.parse(toOcsf([request])) as Record<string, unknown>[];
    expect(finding).toMatchObject({
      class_uid: 2004,
      category_uid: 2,
      type_uid: 200401,
      severity_id: 5,
      time: Date.parse(request.detectedAt),
      metadata: { version: '1.3.0', uid: 'e-1' },
      finding_info: { uid: 'e-1', types: ['attack-signature'] },
      evidences: [
        {
          src_endpoint: { ip: '203.0.113.9' },
          http_request: { http_method: 'GET', url: { path: '/a?x=1' } },
        },
      ],
    });
  });

  it('leaves evidence out when there is none', () => {
    const [finding] = JSON.parse(toOcsf([fakeEvent({ source: 'deployment' })])) as object[];
    expect(finding).not.toHaveProperty('evidences');
  });
});

describe('the SIEM export route', () => {
  const live = async (): Promise<{ revoked: boolean; passwordChangeSatisfied: boolean }> => ({
    revoked: false,
    passwordChangeSatisfied: false,
  });
  const run = (query: string, role: UserRole = UserRole.ADMIN): ReturnType<typeof handleExport> =>
    handleExport(
      `Bearer ${signTestAccessToken({ role })}`,
      new URLSearchParams(query),
      fakeSearchReader({ events: [fakeEvent({ summary: 'GET /cb?token=abc123secret' })] }),
      live,
      () => new Date('2026-12-11T10:00:00Z'),
    );

  it.each([
    ['cef', 'watchdog-events-20261211-1000.cef'],
    ['ocsf', 'watchdog-events-20261211-1000.ocsf.json'],
  ])('exports events as %s with secrets removed', async (format, filename) => {
    const result = await run(`dataset=events&format=${format}`);
    expect(result.file?.filename).toBe(filename);
    expect(String(result.body)).not.toContain('abc123secret');
    expect(String(result.body)).toContain('[REDACTED]');
  });

  it.each(['alerts', 'actions', 'history', 'report'])('has no CEF for %s', async (dataset) => {
    await expect(run(`dataset=${dataset}&format=cef`)).rejects.toMatchObject({ statusCode: 400 });
  });

  it('is admin only', async () => {
    await expect(run('dataset=events&format=ocsf', UserRole.VIEWER)).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});
