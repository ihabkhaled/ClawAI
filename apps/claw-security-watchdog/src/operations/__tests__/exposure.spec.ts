/* eslint-disable security/detect-non-literal-fs-filename -- temporary files and repo paths built here. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import type { WatchdogEvent } from '../../shared/event-bus';
import type { ParsedNginxAccessLine } from '../../watchers/log/types';
import { EXPOSURE_FILES, EXPOSURE_HEADERS } from '../exposure/exposure.constants';
import { runExposureCheck } from '../exposure/exposure-check';
import { runExposureJob } from '../exposure/exposure-job';
import { loadExposureTarget } from '../exposure/exposure-target';
import type {
  ExposureProbes,
  ExposureReport,
  ExposureResponse,
  ExposureStore,
} from '../exposure/exposure.types';
import { EXPOSURE_USER_AGENT, isExposureProbeRequest } from '../exposure/is-exposure-probe';

const HOST = 'site.example';
const NOW = new Date('2026-12-11T10:00:00.000Z');

const GOOD_HEADERS: Record<string, string> = Object.fromEntries(
  EXPOSURE_HEADERS.map((name) => [name, 'x']),
);
const page = (over: Partial<ExposureResponse> = {}): ExposureResponse => ({
  status: 200,
  headers: GOOD_HEADERS,
  body: '<!doctype html><html></html>',
  ...over,
});
const notFound = page({ status: 404, body: 'not found' });

interface Host {
  open?: number[];
  pages?: Record<string, ExposureResponse>;
  legacy?: boolean;
  certError?: string;
}

function probes(host: Host = {}): ExposureProbes & { asked: string[] } {
  const open = host.open ?? [22, 80, 443];
  const asked: string[] = [];
  return {
    asked,
    isPortOpen: async (_name, port) => open.includes(port),
    handshake: async () => ({
      protocol: host.certError ? null : 'TLSv1.3',
      expiresAt: host.certError ? null : '2027-03-01T00:00:00.000Z',
      error: host.certError ?? null,
    }),
    acceptsLegacyTls: async () => host.legacy ?? false,
    get: async (_name, path) => {
      asked.push(path);
      return host.pages?.[path] ?? (path === '/' ? page() : notFound);
    },
  };
}

const ids = (report: ExposureReport): string[] => report.issues.map((issue) => issue.id).sort();

describe('exposure check', () => {
  it('finds nothing wrong with a healthy host', async () => {
    const report = await runExposureCheck(HOST, probes(), NOW);
    expect(report.issues).toEqual([]);
    expect(report.inconclusive).toEqual([]);
    expect(report.openPorts).toEqual([22, 80, 443]);
    expect(report.tls?.protocol).toBe('TLSv1.3');
  });

  it('calls an open database port a confirmed threat and another open port suspicious', async () => {
    const report = await runExposureCheck(HOST, probes({ open: [80, 443, 3000, 6379] }), NOW);
    expect(report.issues.map((issue) => [issue.id, issue.severity])).toEqual([
      ['port:3000', 'suspicious'],
      ['port:6379', 'confirmed-threat'],
    ]);
  });

  it('reports a private file only when its content is really served', async () => {
    const report = await runExposureCheck(
      HOST,
      probes({
        pages: {
          '/.env': page({ body: 'APP_NAME=example\n' }),
          // A catch-all page answering 200 is not the file.
          '/.git/config': page(),
          '/.git/HEAD': page({ status: 403, body: 'ref: refs/heads/main' }),
        },
      }),
      NOW,
    );
    expect(ids(report)).toEqual(['file:/.env']);
    // The body is never kept.
    expect(JSON.stringify(report)).not.toContain('APP_NAME');
  });

  it('names each missing header, and accepts frame-ancestors for X-Frame-Options', async () => {
    const report = await runExposureCheck(
      HOST,
      probes({
        pages: {
          '/': page({
            headers: {
              'content-security-policy': "frame-ancestors 'none'",
              'x-content-type-options': 'nosniff',
              'referrer-policy': 'no-referrer',
            },
          }),
        },
      }),
      NOW,
    );
    expect(ids(report)).toEqual(['header:strict-transport-security']);
  });

  it('follows a redirect only on the same host over HTTPS', async () => {
    const same = probes({
      pages: {
        '/': page({ status: 307, headers: { location: '/en' } }),
        '/en': page(),
      },
    });
    expect((await runExposureCheck(HOST, same, NOW)).issues).toEqual([]);
    for (const location of [
      'https://other.example/',
      `http://${HOST}/x`,
      `https://${HOST}:8443/`,
    ]) {
      const away = probes({ pages: { '/': page({ status: 302, headers: { location } }) } });
      await runExposureCheck(HOST, away, NOW);
      expect(away.asked.filter((path) => !path.startsWith('/.')).slice(0, 1)).toEqual(['/']);
      expect(away.asked).not.toContain('/x');
    }
  });

  it('flags an accepted old protocol and a refused certificate', async () => {
    expect(ids(await runExposureCheck(HOST, probes({ legacy: true }), NOW))).toEqual([
      'tls:legacy-protocol',
    ]);
    expect(
      ids(await runExposureCheck(HOST, probes({ certError: 'CERT_HAS_EXPIRED' }), NOW)),
    ).toEqual(['tls:certificate']);
  });

  it('says only "unreachable" when neither web port answers', async () => {
    const report = await runExposureCheck(HOST, probes({ open: [] }), NOW);
    expect(ids(report)).toEqual(['unreachable:443']);
    expect(report.inconclusive).toEqual(['ports', 'tls', 'headers', 'files']);
  });

  it('marks a part it could not finish as inconclusive', async () => {
    const broken = probes();
    broken.get = async () => {
      throw new Error('socket hang up');
    };
    const report = await runExposureCheck(HOST, broken, NOW);
    expect(report.inconclusive.sort()).toEqual(['files', 'headers']);
  });
});

describe('exposure job: events only for what changed', () => {
  function memory(): ExposureStore & { value: ExposureReport | null } {
    const store = {
      value: null as ExposureReport | null,
      load: async () => store.value,
      save: async (report: ExposureReport) => {
        store.value = report;
      },
    };
    return store;
  }

  async function run(store: ExposureStore, host: Host): Promise<WatchdogEvent[]> {
    const events: WatchdogEvent[] = [];
    await runExposureJob({
      hostname: HOST,
      probes: probes(host),
      store,
      emit: (event) => events.push(event),
      now: () => NOW,
    });
    return events;
  }

  const exposed: Host = { open: [80, 443, 5432] };

  it('reports a problem once, then says when it is fixed', async () => {
    const store = memory();
    const first = await run(store, exposed);
    expect(first.map((event) => [event.severity, event.rawEvidence['kind']])).toEqual([
      ['confirmed-threat', 'exposure-port-open'],
    ]);
    expect(first[0]?.domain).toBe('network');
    expect(await run(store, exposed)).toEqual([]);
    const fixed = await run(store, {});
    expect(fixed.map((event) => [event.severity, event.rawEvidence['kind']])).toEqual([
      ['info', 'exposure-fixed'],
    ]);
  });

  it('never calls a problem fixed when it could not look', async () => {
    const store = memory();
    await run(store, exposed);
    const down = await run(store, { open: [] });
    expect(down.map((event) => event.rawEvidence['kind'])).toEqual(['exposure-unreachable']);
    expect(store.value?.issues.map((issue) => issue.id).sort()).toEqual([
      'port:5432',
      'unreachable:443',
    ]);
    // Back up with the port still open: the outage is fixed, the port is not new.
    const back = await run(store, exposed);
    expect(back.map((event) => event.rawEvidence['kind'])).toEqual(['exposure-fixed']);
  });

  it('reports again when the earlier result cannot be read', async () => {
    const store = memory();
    await run(store, exposed);
    const unreadable: ExposureStore = {
      load: async () => {
        throw new Error('mongo down');
      },
      save: store.save,
    };
    expect(await run(unreadable, exposed)).toHaveLength(1);
  });
});

describe('exposure target', () => {
  it('takes the first configured host name', () => {
    expect(loadExposureTarget(['Site.Example', 'other.example'])).toBe('site.example');
  });

  it.each([
    '',
    'localhost',
    '127.0.0.1',
    '169.254.169.254',
    '[::1]',
    'https://site.example',
    'site.example/path',
    'site.example:8080',
    'user@site.example',
    'site example.com',
  ])('refuses %j', (value) => {
    expect(loadExposureTarget([value])).toBeNull();
  });

  it('is off when nothing is configured', () => {
    expect(loadExposureTarget([])).toBeNull();
  });
});

describe("the watchdog's own exposure requests", () => {
  const line = (over: Partial<ParsedNginxAccessLine>): ParsedNginxAccessLine =>
    ({
      method: 'GET',
      path: '/.env',
      userAgent: EXPOSURE_USER_AGENT,
      referer: '-',
      ...over,
    }) as ParsedNginxAccessLine;

  it('are recognised', () => {
    for (const path of ['/', ...EXPOSURE_FILES.map((file) => file.path)]) {
      expect(isExposureProbeRequest(line({ path }))).toBe(true);
    }
  });

  it.each([
    { userAgent: 'claw-watchdog-exposure' },
    { userAgent: `claw-watchdog-exposure ${'0'.repeat(32)}` },
    { method: 'POST' },
    { path: '/.env?x=1' },
    { path: '/wp-login.php' },
    { referer: 'https://evil.example/' },
  ])('are not imitated by %j', (over) => {
    expect(isExposureProbeRequest(line(over))).toBe(false);
  });

  // The scan jail bans after two such requests; the watchdog reaches the edge from a docker address.
  it('come from a range fail2ban ignores', () => {
    const jail = readFileSync(
      fileURLToPath(
        new URL('../../../../../infra/fail2ban/jail.d/claw-nginx.local', import.meta.url),
      ),
      'utf8',
    );
    expect(jail).toMatch(/^ignoreip = .*\b172\.16\.0\.0\/12\b/m);
  });
});
