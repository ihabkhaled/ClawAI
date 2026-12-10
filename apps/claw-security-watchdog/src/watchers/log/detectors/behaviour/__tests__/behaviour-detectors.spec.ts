import { describe, expect, it } from 'vitest';
import type { WatchdogEvent } from '../../../../../shared/event-bus';
import { SELF_PROBE_PATH, SELF_PROBE_USER_AGENT } from '../../../../../self-test/is-self-probe';
import { loadLogWatcherConfig } from '../../../config';
import { LogWatcherEngine } from '../../../log-watcher.engine';
import type { ParsedNginxAccessLine } from '../../../types';
import { BehaviourDetectors } from '../behaviour-detectors';
import { describeRequestLineAnomaly, MethodAnomalyDetector } from '../method-anomaly.detector';
import { PathSweepDetector } from '../path-sweep.detector';

const SOURCE = '192.0.2.9';
const START = Date.UTC(2026, 11, 10, 8, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const config = loadLogWatcherConfig();

function line(over: Partial<ParsedNginxAccessLine> = {}): ParsedNginxAccessLine {
  return {
    kind: 'nginx-access',
    time: null,
    remoteAddr: SOURCE,
    method: 'GET',
    path: '/',
    protocol: 'HTTP/1.1',
    status: 200,
    bytesSent: 500,
    referer: '-',
    userAgent: 'Mozilla/5.0',
    crawlerClaimed: 'none',
    crawlerVerdict: 'none',
    raw: '',
    ...over,
  };
}

const quiet = { hasAttackSignature: false, credentialReported: false };
const missing = (index: number, over: Partial<ParsedNginxAccessLine> = {}): ParsedNginxAccessLine =>
  line({ path: `/missing-${index}`, status: 404, ...over });

function kinds(
  detectors: BehaviourDetectors,
  lines: readonly [ParsedNginxAccessLine, number][],
  signals = quiet,
): string[] {
  return lines.flatMap(([entry, atMs]) =>
    detectors.observe(entry, atMs, signals).map((finding) => finding.kind),
  );
}

const sweepLines = (
  count: number,
  over: Partial<ParsedNginxAccessLine> = {},
): [ParsedNginxAccessLine, number][] =>
  Array.from({ length: count }, (_, index) => [missing(index, over), START + index * 1_000]);

describe('path-sweep', () => {
  it('fires on the 20th different missing path, once', () => {
    expect(kinds(new BehaviourDetectors(config), sweepLines(19))).toEqual([]);
    expect(kinds(new BehaviourDetectors(config), sweepLines(60))).toEqual(['path-sweep']);
  });

  it('does not count the same path twice, whatever its query', () => {
    const lines: [ParsedNginxAccessLine, number][] = Array.from({ length: 50 }, (_, index) => [
      line({ path: `/gone?v=${index}`, status: 404 }),
      START + index,
    ]);
    expect(kinds(new BehaviourDetectors(config), lines)).toEqual([]);
  });

  it('does not fire when the paths are spread beyond the window', () => {
    const lines: [ParsedNginxAccessLine, number][] = Array.from({ length: 40 }, (_, index) => [
      missing(index),
      START + index * MINUTE,
    ]);
    expect(kinds(new BehaviourDetectors(config), lines)).toEqual([]);
  });

  it('ignores a verified crawler, old build files and successful browsing', () => {
    expect(
      kinds(new BehaviourDetectors(config), sweepLines(100, { crawlerVerdict: 'verified' })),
    ).toEqual([]);
    const chunks: [ParsedNginxAccessLine, number][] = Array.from({ length: 50 }, (_, index) => [
      line({ path: `/_next/static/chunks/${index}.js`, status: 404 }),
      START + index,
    ]);
    expect(kinds(new BehaviourDetectors(config), chunks)).toEqual([]);
    expect(kinds(new BehaviourDetectors(config), sweepLines(100, { status: 200 }))).toEqual([]);
  });

  it('ignores health checks', () => {
    const checks: [ParsedNginxAccessLine, number][] = Array.from({ length: 500 }, (_, index) => [
      line({ path: '/api/v1/health', remoteAddr: '127.0.0.1', userAgent: 'Wget' }),
      START + index * 10_000,
    ]);
    expect(kinds(new BehaviourDetectors(config), checks)).toEqual([]);
  });

  it('keeps a bounded number of addresses under a flood', () => {
    const detector = new PathSweepDetector(config);
    for (let index = 0; index < 20_000; index += 1) {
      detector.observe(missing(index, { remoteAddr: `flood-${index}` }), START + index);
    }
    expect(detector.trackedSources).toBe(5_000);
  });

  it('never says a sweep took 0 seconds', () => {
    const detector = new PathSweepDetector({ pathSweepThreshold: 2, pathSweepWindowMs: MINUTE });
    detector.observe(missing(1), START);
    expect(detector.observe(missing(2), START)?.summary).toContain('within 1 second');
    expect(detector.observe(missing(2), START)?.summary ?? '').not.toContain('0 seconds');
  });

  it('stores redacted, capped sample paths', () => {
    const detector = new PathSweepDetector({ pathSweepThreshold: 2, pathSweepWindowMs: MINUTE });
    detector.observe(line({ path: `/${'a'.repeat(5_000)}`, status: 404 }), START);
    const finding = detector.observe(missing(1), START + 1);
    const { samplePaths } = finding?.evidence as { samplePaths: string[] };
    expect(samplePaths).toHaveLength(2);
    expect(samplePaths[0]?.length).toBeLessThanOrEqual(201);
    expect(finding?.outcome).toBe('not-found');
  });
});

describe('slow-scan', () => {
  const probes = ['/.env', '/wp-login.php', '/.git/config', '/phpmyadmin/', '/actuator/env'];
  const spaced = (count: number, gapMs: number): [ParsedNginxAccessLine, number][] =>
    probes
      .slice(0, count)
      .map((path, index) => [line({ path, status: 404 }), START + index * gapMs]);

  it('fires on the 5th scanner path spread over at least an hour', () => {
    expect(kinds(new BehaviourDetectors(config), spaced(5, 70 * MINUTE))).toEqual(['slow-scan']);
    expect(kinds(new BehaviourDetectors(config), spaced(5, 15 * MINUTE))).toEqual(['slow-scan']);
    expect(kinds(new BehaviourDetectors(config), spaced(4, 70 * MINUTE))).toEqual([]);
  });

  it('is not raised by a quick burst, by old hits or by ordinary missing pages', () => {
    expect(kinds(new BehaviourDetectors(config), spaced(5, MINUTE))).toEqual([]);
    expect(kinds(new BehaviourDetectors(config), spaced(5, 7 * HOUR))).toEqual([]);
    const ordinary: [ParsedNginxAccessLine, number][] = Array.from({ length: 10 }, (_, index) => [
      missing(index),
      START + index * HOUR,
    ]);
    expect(kinds(new BehaviourDetectors(config), ordinary)).toEqual([]);
  });
});

describe('method-anomaly', () => {
  it.each(['TRACE', 'PROPFIND', 'CONNECT', 'TRACK', 'DEBUG'])('flags %s', (method) => {
    expect(describeRequestLineAnomaly(line({ method }))).toBe('unusual-method');
  });

  it.each([
    { method: '\\x16\\x03\\x01', path: '', protocol: '' },
    { method: 'GET', path: '/', protocol: '' },
    { method: 'get', path: '/', protocol: 'HTTP/1.1' },
    { method: 'SSH-2.0-Go', path: '', protocol: '' },
  ])('flags the malformed line $method', (request) => {
    expect(describeRequestLineAnomaly(request)).toBe('malformed-request-line');
  });

  it.each(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])('accepts %s', (method) => {
    for (const protocol of ['HTTP/1.0', 'HTTP/1.1', 'HTTP/2.0', 'HTTP/3.0']) {
      expect(describeRequestLineAnomaly(line({ method, protocol }))).toBeNull();
    }
  });

  it('ignores a connection that sent nothing', () => {
    expect(describeRequestLineAnomaly({ method: '-', path: '', protocol: '' })).toBeNull();
    expect(describeRequestLineAnomaly({ method: '', path: '', protocol: '' })).toBeNull();
  });

  it('reports once per address, and again at once when the answer changes', () => {
    const detector = new MethodAnomalyDetector();
    const refused = line({ method: 'TRACE', status: 405 });
    expect(detector.observe(refused, START)?.outcome).toBe('refused');
    expect(detector.observe(refused, START + MINUTE)).toBeNull();
    expect(detector.observe(line({ method: 'TRACE' }), START + MINUTE)?.outcome).toBe('served');
    expect(detector.observe(refused, START + 11 * MINUTE)).not.toBeNull();
  });

  it('stays fast on hostile input', () => {
    const started = performance.now();
    describeRequestLineAnomaly({
      method: 'A'.repeat(200_000),
      path: '/',
      protocol: `HTTP/${'1'.repeat(200_000)}`,
    });
    describeRequestLineAnomaly({
      method: 'GET',
      path: '/',
      protocol: `HTTP/${'1.'.repeat(1e5)}`,
    });
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('a request the web server rejected before logging it ("-")', () => {
  const rejected = line({ method: '-', path: '', protocol: '', status: 400, bytesSent: 150 });

  it('says nothing about one or two', () => {
    const detector = new MethodAnomalyDetector();
    expect(detector.observe(rejected, START)).toBeNull();
    expect(detector.observe(rejected, START + 1_000)).toBeNull();
  });

  it('reports the third within 10 minutes, once', () => {
    const detector = new MethodAnomalyDetector();
    const found = [0, 1, 2, 3, 4, 5, 6].map((second) =>
      detector.observe(rejected, START + second * 1_000),
    );
    expect(found.filter((finding) => finding !== null)).toHaveLength(1);
    expect(found[2]).toMatchObject({
      kind: 'method-anomaly',
      severity: 'suspicious',
      source: SOURCE,
      evidence: { anomaly: 'rejected-request', rejected: 3 },
    });
    expect(found[2]?.summary).toBe(
      `3 requests from "${SOURCE}" rejected by the web server (400). What was asked is not in the log.`,
    );
  });

  it('does not add up requests more than 10 minutes apart', () => {
    const detector = new MethodAnomalyDetector();
    for (let index = 0; index < 6; index += 1) {
      expect(detector.observe(rejected, START + index * 6 * MINUTE)).toBeNull();
    }
  });

  it('counts each address on its own', () => {
    const detector = new MethodAnomalyDetector();
    for (const remoteAddr of ['192.0.2.1', '192.0.2.2', '192.0.2.3']) {
      expect(detector.observe({ ...rejected, remoteAddr }, START)).toBeNull();
    }
  });

  it.each([
    ['timeouts', { status: 408, bytesSent: 0 }],
    ['connections closed without a request', { status: 400, bytesSent: 0 }],
  ])('never reports repeated %s', (_name, over) => {
    const detector = new MethodAnomalyDetector();
    for (let second = 0; second < 20; second += 1) {
      expect(detector.observe({ ...rejected, ...over }, START + second * 1_000)).toBeNull();
    }
  });

  it('counts a line whose size cannot be read', () => {
    const detector = new MethodAnomalyDetector();
    const unreadable = { ...rejected, bytesSent: -1 };
    detector.observe(unreadable, START);
    detector.observe(unreadable, START);
    expect(detector.observe(unreadable, START)).not.toBeNull();
  });

  it('keeps a bounded number of addresses', () => {
    const detector = new MethodAnomalyDetector();
    for (let index = 0; index < 6_000; index += 1) {
      detector.observe({ ...rejected, remoteAddr: `source-${index}` }, START);
    }
    expect(detector.trackedSources).toBeLessThanOrEqual(5_000);
  });
});

describe('success-after-attack', () => {
  const probe = line({ path: '/.env', status: 404 });
  const admin = line({ path: '/api/v1/admin/users' });
  const login = line({ method: 'POST', path: '/api/v1/auth/login' });
  const exported = line({ path: '/api/v1/chat-threads/abc/export?format=json' });

  it.each([
    ['admin', admin],
    ['login', login],
    ['export', exported],
  ])('fires on a successful %s request after a scanner probe', (_route, request) => {
    const found = kinds(new BehaviourDetectors(config), [
      [probe, START],
      [request, START + MINUTE],
      [request, START + 2 * MINUTE],
    ]);
    expect(found).toEqual(['success-after-attack']);
  });

  it('needs an attack inside the last 15 minutes', () => {
    expect(kinds(new BehaviourDetectors(config), [[admin, START]])).toEqual([]);
    expect(
      kinds(new BehaviourDetectors(config), [
        [probe, START],
        [admin, START + 15 * MINUTE],
      ]),
    ).toEqual([]);
  });

  it.each([
    line({ path: '/api/v1/admin/users', status: 403 }),
    line({ method: 'OPTIONS', path: '/api/v1/admin/users', status: 204 }),
    line({ path: '/api/v1/users/me' }),
    line({ path: '/pricing' }),
    line({ path: '/export' }),
  ])('stays quiet for $method $path $status', (request) => {
    expect(
      kinds(new BehaviourDetectors(config), [
        [probe, START],
        [request, START + MINUTE],
      ]),
    ).toEqual([]);
  });

  it('leaves a sign-in after attack text to credential-attack-succeeded', () => {
    const detectors = new BehaviourDetectors(config);
    detectors.observe(line(), START, { hasAttackSignature: true, credentialReported: false });
    expect(detectors.observe(login, START + MINUTE, quiet)).toEqual([]);
    expect(detectors.observe(admin, START + MINUTE, quiet).map((f) => f.kind)).toEqual([
      'success-after-attack',
    ]);
  });

  it('says nothing about a success the credential detector already reported', () => {
    const detectors = new BehaviourDetectors(config);
    detectors.observe(probe, START, quiet);
    expect(
      detectors.observe(login, START + MINUTE, { ...quiet, credentialReported: true }),
    ).toEqual([]);
  });
});

describe('large-response-after-attack', () => {
  const probe = line({ path: '/.env', status: 404 });
  const big = (bytesSent: number, path = '/api/v1/files/1/content'): ParsedNginxAccessLine =>
    line({ path, bytesSent });
  const after = (request: ParsedNginxAccessLine): string[] =>
    kinds(new BehaviourDetectors(config), [
      [probe, START],
      [request, START + MINUTE],
    ]);

  it('fires from 1 MiB on an API route', () => {
    expect(after(big(1_048_576))).toEqual(['large-response-after-attack']);
    expect(after(big(1_048_575))).toEqual([]);
    expect(after(big(9_000_000, '/video.mp4'))).toEqual([]);
  });

  it('stays quiet without attack history', () => {
    expect(kinds(new BehaviourDetectors(config), [[big(9_000_000), START]])).toEqual([]);
  });
});

describe('the engine', () => {
  function replay(lines: readonly string[]): WatchdogEvent[] {
    const events: WatchdogEvent[] = [];
    const engine = new LogWatcherEngine(config, (event) => events.push(event));
    for (const [index, text] of lines.entries()) {
      engine.processLine({ source: 'nginx-access', filePath: '/l', line: text, seq: index + 1 });
    }
    return events;
  }

  const raw = (request: string, status: number, userAgent = 'Mozilla/5.0'): string =>
    `192.0.2.7 - - [10/Dec/2026:02:26:37 +0000] "${request}" ${status} 146 "-" "${userAgent}" crawler=none verdict=none`;

  it('publishes a behaviour finding with its kind and request facts', () => {
    const events = replay([raw('TRACE / HTTP/1.1', 405)]);
    expect(events).toHaveLength(1);
    expect(events[0]?.rawEvidence).toMatchObject({
      kind: 'method-anomaly',
      outcome: 'refused',
      evidence: { method: 'TRACE', status: 405 },
    });
  });

  it('raises one method-anomaly for the lines nginx writes for rejected HTTP/2 requests', () => {
    const logged = `192.0.2.7 - - [10/Dec/2026:16:47:49 +0000] "-" 400 150 "-" "-" rid=e3d0 rt=0.000 ust="-" uaddr="-" host="nginx" rlen=57 probe=0 limit=- crawler= verdict=none`;
    expect(replay([logged])).toEqual([]);
    const events = replay([logged, logged, logged, logged]);
    expect(events).toHaveLength(1);
    expect(events[0]?.rawEvidence).toMatchObject({
      kind: 'method-anomaly',
      outcome: 'refused-at-edge',
    });
  });

  it('records a self-probe as one info event and feeds nothing else', () => {
    const own = raw(`GET ${SELF_PROBE_PATH} HTTP/1.1`, 404, SELF_PROBE_USER_AGENT);
    const events = replay([own]);
    expect(events).toHaveLength(1);
    expect(events[0]?.severity).toBe('info');
    expect(events[0]?.rawEvidence['kind']).toBe('self-probe');
    // Its 404 did not count towards a sweep, and it left no attack history behind.
    const sweep = Array.from({ length: 19 }, (_, i) => raw(`GET /missing-${i} HTTP/1.1`, 404));
    const after = replay([own, ...sweep, raw('GET /api/v1/admin/users HTTP/1.1', 200)]);
    expect(after.map((event) => event.rawEvidence['kind'])).toEqual(['self-probe']);
  });
});
