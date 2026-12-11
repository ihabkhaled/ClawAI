/* eslint-disable security/detect-non-literal-fs-filename, security/detect-non-literal-regexp -- paths and patterns are constants of this repository. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { SCANNER_PROBE_PATTERNS } from '../../outcome/scanner-probe.constants';
import { DecoyDetector, decoyTypeOf } from '../decoy/decoy.detector';
import { DECOY_FILE_PATHS, DECOY_LOGIN_PATHS } from '../decoy/decoy-paths.constants';
import { accessLine, NOW, VISITOR } from './fixtures';

const CONFIGS = [
  '../../../../../infra/nginx/locations.conf',
  '../../../../../infra/nginx/nginx.distributed.conf.template',
];
const ALL = [...DECOY_LOGIN_PATHS, ...DECOY_FILE_PATHS];

function decoyLocations(config: string): RegExp[] {
  const text = readFileSync(fileURLToPath(new URL(config, import.meta.url)), 'utf8');
  const section = text.slice(text.indexOf('Decoy traps'), text.indexOf('Contact form'));
  return [...section.matchAll(/location ~\* (\S+) \{/g)].map(
    (match) => new RegExp(match[1] ?? '', 'i'),
  );
}

describe('decoy paths', () => {
  it.each(CONFIGS)('are exactly the ones %s answers', (config) => {
    const [login, file, ...others] = decoyLocations(config);
    expect(others).toEqual([]);
    expect(DECOY_LOGIN_PATHS.every((path) => login?.test(path))).toBe(true);
    expect(DECOY_FILE_PATHS.every((path) => file?.test(path))).toBe(true);
    // Nothing the server answers is missing here: every alternative in the config is listed.
    const alternatives = [login, file].map((regex) => regex?.source.split('|').length ?? 0);
    expect(alternatives).toEqual([DECOY_LOGIN_PATHS.length, DECOY_FILE_PATHS.length]);
  });

  it.each(CONFIGS)('collect nothing in %s', (config) => {
    const text = readFileSync(fileURLToPath(new URL(config, import.meta.url)), 'utf8');
    const section = text.slice(text.indexOf('Decoy traps'), text.indexOf('Contact form'));
    expect(section).not.toContain('proxy_pass');
    expect(section).not.toMatch(/<input[^>]*\sname=/);
    expect(section).toContain('noindex, nofollow');
  });

  it('are not paths the site already serves or links to', () => {
    for (const path of ALL) {
      expect(path.startsWith('/api/')).toBe(false);
      expect(['/login', '/admin', '/en/login']).not.toContain(path);
    }
  });

  it('are not already caught by the scanner-probe 404, which would hide them', () => {
    for (const path of ALL) {
      expect(SCANNER_PROBE_PATTERNS.some((pattern) => new RegExp(pattern, 'i').test(path))).toBe(
        false,
      );
    }
  });

  it.each([
    ['/administrator/login', 'login'],
    ['/Admin-Console/Login/', 'login'],
    ['//clawai-admin//login?next=%2F', 'login'],
    ['/backup/env%2Etxt', 'file'],
    ['/config/secrets.env', 'file'],
  ])('reads %s as a %s decoy', (target, type) => {
    expect(decoyTypeOf(target)).toBe(type);
  });

  it.each(['/', '/en/login', '/admin', '/administrator', '/backup/env.txt.bak', '/%E0%A4%A'])(
    'leaves %s alone',
    (target) => {
      expect(decoyTypeOf(target)).toBeNull();
    },
  );
});

describe('DecoyDetector', () => {
  const hit = accessLine({ path: '/administrator/login' });

  it('reports a request as a confirmed threat', () => {
    const finding = new DecoyDetector().observe(hit, NOW);
    expect(finding).toMatchObject({
      kind: 'decoy-hit',
      severity: 'confirmed-threat',
      source: VISITOR,
      evidence: { decoy: 'login' },
    });
  });

  it('reports the same address and decoy once an hour', () => {
    const detector = new DecoyDetector();
    expect(detector.observe(hit, NOW)).not.toBeNull();
    expect(detector.observe(hit, NOW + 59 * 60_000)).toBeNull();
    expect(detector.observe(hit, NOW + 61 * 60_000)).not.toBeNull();
  });

  it('only warns when a verified search crawler asked', () => {
    const line = accessLine({ path: '/backup/env.txt', crawlerVerdict: 'verified' });
    expect(new DecoyDetector().observe(line, NOW)?.severity).toBe('suspicious');
  });

  it('says nothing about an ordinary request', () => {
    expect(new DecoyDetector().observe(accessLine(), NOW)).toBeNull();
  });
});
