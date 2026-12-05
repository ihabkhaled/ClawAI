import { X509Certificate } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import type { NginxFinding } from './types';

export interface TlsBasicsCheckOptions {
  /** Certificate file nginx's `ssl_certificate` directive points at (see `config.ts`). */
  tlsCertPath: string;
  /** A certificate expiring within this many days is flagged. */
  tlsExpiryWarningDays: number;
  /** Injected for tests; defaults to reading the real file off disk. */
  readCertFile?: (certPath: string) => Promise<Buffer | string>;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function defaultReadCertFile(certPath: string): Promise<Buffer> {
  // `certPath` always comes from this watcher's own config (`config.ts`'s `tlsCertPath`,
  // env-var/fixed path) — never a user/network path.
  // eslint-disable-next-line security/detect-non-literal-fs-filename
  return readFile(certPath);
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Verifies the TLS basics this watcher is responsible for: the certificate file nginx's config
 * points at is present, parses as a real X.509 certificate, and is not already expired or about
 * to expire.
 *
 * There is a separate `cert` domain watcher for certificate-lifecycle tracking in general — this
 * check exists because a missing/expired cert here is ALSO an nginx-config-health problem (nginx
 * fails to serve TLS at all with a bad `ssl_certificate` path), so per the brief, findings from
 * this function are always wrapped as domain `'nginx'` by `index.ts`, never `'cert'`: this
 * watcher never emits into the cert watcher's domain, it only folds the same underlying fact into
 * its own config-health picture.
 */
export async function checkTlsBasics(options: TlsBasicsCheckOptions): Promise<NginxFinding[]> {
  const readCertFile = options.readCertFile ?? defaultReadCertFile;

  let raw: Buffer | string;
  try {
    raw = await readCertFile(options.tlsCertPath);
  } catch (error) {
    return [
      {
        severity: 'confirmed-threat',
        kind: 'tls-cert-missing',
        source: options.tlsCertPath,
        summary: `TLS certificate file "${options.tlsCertPath}" is missing or unreadable — nginx cannot serve TLS with this config`,
        evidence: { certPath: options.tlsCertPath, error: describeError(error) },
      },
    ];
  }

  let certificate: X509Certificate;
  try {
    certificate = new X509Certificate(raw);
  } catch (error) {
    return [
      {
        severity: 'confirmed-threat',
        kind: 'tls-cert-unparseable',
        source: options.tlsCertPath,
        summary: `TLS certificate file "${options.tlsCertPath}" could not be parsed as an X.509 certificate`,
        evidence: { certPath: options.tlsCertPath, error: describeError(error) },
      },
    ];
  }

  const validToMs = new Date(certificate.validTo).getTime();
  const daysRemaining = (validToMs - Date.now()) / MS_PER_DAY;

  if (daysRemaining <= 0) {
    return [
      {
        severity: 'confirmed-threat',
        kind: 'tls-cert-expired',
        source: options.tlsCertPath,
        summary: `TLS certificate "${options.tlsCertPath}" expired ${Math.round(Math.abs(daysRemaining))} day(s) ago`,
        evidence: { certPath: options.tlsCertPath, validTo: certificate.validTo, daysRemaining },
      },
    ];
  }

  if (daysRemaining <= options.tlsExpiryWarningDays) {
    return [
      {
        severity: 'suspicious',
        kind: 'tls-cert-expiring-soon',
        source: options.tlsCertPath,
        summary: `TLS certificate "${options.tlsCertPath}" expires in ${Math.round(daysRemaining)} day(s)`,
        evidence: { certPath: options.tlsCertPath, validTo: certificate.validTo, daysRemaining },
      },
    ];
  }

  return [];
}
