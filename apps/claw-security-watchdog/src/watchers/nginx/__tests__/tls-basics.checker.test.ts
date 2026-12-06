import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as NodeCryptoModule from 'node:crypto';

// `checkTlsBasics` parses a real X.509 certificate via node:crypto's `X509Certificate`. Rather
// than shipping a throwaway self-signed cert fixture, this fakes just that class so each test can
// control `validTo` directly and assert the resulting severity/kind precisely.
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeCryptoModule>();
  class FakeX509Certificate {
    validTo: string;
    constructor(raw: string | Buffer) {
      const text = raw.toString();
      if (text === 'UNPARSEABLE') {
        throw new Error('not a certificate');
      }
      const match = /VALID_TO=([^\n]+)/.exec(text);
      this.validTo = match?.[1] ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toUTCString();
    }
  }
  return { ...actual, X509Certificate: FakeX509Certificate };
});

const { checkTlsBasics } = await import('../tls-basics.checker');

function certValidUntil(msFromNow: number): string {
  return `VALID_TO=${new Date(Date.now() + msFromNow).toUTCString()}`;
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe('checkTlsBasics', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('reports nothing for a cert that is comfortably within its validity window', async () => {
    const findings = await checkTlsBasics({
      tlsCertPath: '/etc/nginx/certs/claw.crt',
      tlsExpiryWarningDays: 14,
      readCertFile: async () => certValidUntil(60 * DAY_MS),
    });
    expect(findings).toEqual([]);
  });

  it('flags a cert expiring within the warning window as suspicious', async () => {
    const findings = await checkTlsBasics({
      tlsCertPath: '/etc/nginx/certs/claw.crt',
      tlsExpiryWarningDays: 14,
      readCertFile: async () => certValidUntil(5 * DAY_MS),
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'suspicious', kind: 'tls-cert-expiring-soon' });
  });

  it('flags an already-expired cert as confirmed-threat', async () => {
    const findings = await checkTlsBasics({
      tlsCertPath: '/etc/nginx/certs/claw.crt',
      tlsExpiryWarningDays: 14,
      readCertFile: async () => certValidUntil(-3 * DAY_MS),
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'confirmed-threat', kind: 'tls-cert-expired' });
  });

  it('flags a missing/unreadable cert file as a suspicious monitoring-gap', async () => {
    const findings = await checkTlsBasics({
      tlsCertPath: '/etc/nginx/certs/claw.crt',
      tlsExpiryWarningDays: 14,
      readCertFile: async () => {
        throw new Error('ENOENT: no such file');
      },
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ severity: 'suspicious', kind: 'monitoring-gap' });
  });

  it('uses the first certificate of a PEM bundle as the leaf', async () => {
    const bundle = [
      `-----BEGIN CERTIFICATE-----\n${certValidUntil(5 * DAY_MS)}\n-----END CERTIFICATE-----`,
      `-----BEGIN CERTIFICATE-----\n${certValidUntil(900 * DAY_MS)}\n-----END CERTIFICATE-----`,
    ].join('\n');
    const findings = await checkTlsBasics({
      tlsCertPath: '/certs/claw.crt',
      tlsExpiryWarningDays: 14,
      readCertFile: async () => bundle,
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: 'tls-cert-expiring-soon' });
  });

  it('flags a file that is not a parseable certificate as confirmed-threat', async () => {
    const findings = await checkTlsBasics({
      tlsCertPath: '/etc/nginx/certs/claw.crt',
      tlsExpiryWarningDays: 14,
      readCertFile: async () => 'UNPARSEABLE',
    });
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      severity: 'confirmed-threat',
      kind: 'tls-cert-unparseable',
    });
  });
});
