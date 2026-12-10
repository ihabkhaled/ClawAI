import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isScannerProbe } from '../classify-outcome';
import { SCANNER_PROBE_PATTERNS } from '../scanner-probe.constants';

const REPO_ROOT = new URL('../../../../../', import.meta.url);

/** The `"~*<regex>" 1;` entries of the `$claw_scanner_probe` map in one nginx file. */
function nginxProbePatterns(relativePath: string): string[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- two fixed repo files.
  const text = readFileSync(fileURLToPath(new URL(relativePath, REPO_ROOT)), 'utf8');
  const start = text.indexOf('map $request_uri $claw_scanner_probe');
  const block = text.slice(start, text.indexOf('\n    }', start));
  return [...block.matchAll(/^\s*"~\*(.+)"\s+1;\s*$/gm)].map((match) => match[1] ?? '');
}

const PROBES = [
  '/@fs/etc/passwd',
  '/@fs/etc/passwd?raw??',
  '/@fs/etc/passwd?import&raw??',
  '/..%2F..%2F..%2F..%2Fetc%2Fpasswd',
  '/%252e%252e/%252e%252e/etc/passwd',
  '/.env',
  '/.git/config',
  '/wp-login.php',
  '/backup.sql',
  '/docker-compose.yml',
  '/search?file=../../etc/passwd',
];

const ORDINARY = [
  '/',
  '/en/pricing',
  '/.well-known/security.txt',
  '/api/v1/files/report.sql',
  '/_next/static/chunks/main.js',
  '/search?q=..%2Fdocs',
  '/api/v1/auth/login',
];

describe('scanner probe rules', () => {
  it.each(['infra/nginx/nginx.conf', 'infra/nginx/nginx.distributed.conf.template'])(
    'are the same rules %s answers with its own 404',
    (file) => {
      expect(nginxProbePatterns(file)).toEqual([...SCANNER_PROBE_PATTERNS]);
    },
  );

  it.each(PROBES)('matches %s', (path) => {
    expect(isScannerProbe(path)).toBe(true);
  });

  it.each(ORDINARY)('leaves %s alone', (path) => {
    expect(isScannerProbe(path)).toBe(false);
  });
});
