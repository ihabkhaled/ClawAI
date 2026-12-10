import { describe, expect, it } from 'vitest';
import { classifyEventSeverity } from '../../../explorer/classify-severity';
import { toEvidenceView, readPriorSuccess } from '../../../explorer/alert-detail';
import type { WatchdogEvent } from '../../../shared/event-bus';
import { loadLogWatcherConfig } from '../config';
import { isSecretPath } from '../detectors/probe-succeeded.detector';
import { ResponseSizeBaseline } from '../detectors/response-size-baseline';
import { LogWatcherEngine } from '../log-watcher.engine';
import { parseNginxAccessLine } from '../parsers/nginx-access-log.parser';

/** Regressions for the false alarms and missed attacks found by replaying real traffic shapes. */

const IP = '192.0.2.40';
const START = Date.UTC(2026, 11, 10, 8, 0, 0);
const LOGIN = '/api/v1/auth/login';

interface Request {
  path: string;
  method?: string;
  status?: number;
  bytes?: number;
  ip?: string;
}

function accessLine(request: Request, atMs: number): string {
  const { path, method = 'GET', status = 200, bytes = 5_000, ip = IP } = request;
  const time = new Date(atMs).toISOString().slice(11, 19);
  return `${ip} - - [10/Dec/2026:${time} +0000] "${method} ${path} HTTP/2.0" ${status} ${bytes} "-" "Mozilla/5.0" crawler= verdict=none`;
}

function run(requests: readonly Request[], stepMs = 1_000): WatchdogEvent[] {
  const events: WatchdogEvent[] = [];
  const engine = new LogWatcherEngine(loadLogWatcherConfig(), (event) => events.push(event));
  for (const [index, request] of requests.entries()) {
    const line = accessLine(request, START + index * stepMs);
    engine.processLine({ source: 'nginx-access', filePath: '/l', line, seq: index + 1 });
  }
  return events;
}

const kinds = (events: readonly WatchdogEvent[]): unknown[] =>
  events.map((event) => event.rawEvidence['kind']);
const classes = (events: readonly WatchdogEvent[]): string[] =>
  events.map((event) => classifyEventSeverity(event));
const evidenceOf = (event: WatchdogEvent | undefined): Record<string, unknown> =>
  (event?.rawEvidence['evidence'] ?? {}) as Record<string, unknown>;
const search = (text: string, key = 'q'): string =>
  `/threads/discover?${key}=${encodeURIComponent(text)}`;
const times = (count: number, request: Request): Request[] =>
  Array.from({ length: count }, () => request);

describe('searching for a file name is not reading the file', () => {
  it.each([
    search('how to read /etc/passwd in linux'),
    search('what is /etc/shadow'),
    search('/etc/passwd', 'search'),
    '/api/v1/admin/watchdog/events?q=%2Fetc%2Fpasswd',
    '/en?page=how+to+read+%2Fetc%2Fpasswd',
  ])('does not call %s a served file read', (path) => {
    const events = run([{ path }]);
    expect(kinds(events)).not.toContain('attack-served');
    expect(classes(events)).not.toContain('critical');
  });

  it.each([
    '/api/v1/files?path=/etc/passwd',
    '/api/v1/files?path=/etc/hosts',
    '/api/v1/files?path=/proc/self/cmdline',
    '/api/v1/files?path=C:%5CWindows%5CSystem32%5Cdrivers%5Cetc%5Chosts',
    '/api/v1/files?path=/root/.ssh/id_rsa',
    '/api/v1/files?path=/var/run/secrets/kubernetes.io/serviceaccount/token',
    '/api/v1/files?path=..%2f.env',
    '/api/v1/files?file=../../app/package.json',
    '/api/v1/x?url=file:///etc/passwd',
  ])('calls %s a served file read', (path) => {
    expect(kinds(run([{ path }]))).toEqual(['attack-served']);
  });
});

describe('a search does not mark the address', () => {
  const admin = { path: '/api/v1/admin/billing' };
  const login = { path: LOGIN, method: 'POST' };

  it.each([
    search('union select', 'search'),
    search('<script>'),
    search('javascript:alert(1)'),
    search('/etc/passwd'),
  ])('lets the user carry on after %s', (path) => {
    const events = run([{ path }, login, admin, { path: '/api/v1/files/1', bytes: 5_000_000 }]);
    expect(kinds(events)).toEqual(['attack-signature']);
  });

  it('still follows an address whose attack was in the path', () => {
    expect(kinds(run([{ path: '/x/..%2F..%2Fdocs', status: 404 }, admin]))).toEqual([
      'attack-signature',
      'success-after-attack',
    ]);
  });

  it('writes "An admin request", not "A admin request"', () => {
    const events = run([{ path: '/.env', status: 404 }, admin]);
    expect(events.at(-1)?.summary).toMatch(/^An admin request succeeded/);
  });
});

describe('a request that got no content is at most suspicious', () => {
  it.each([401, 403])('stays medium when answered %i', (status) => {
    const events = run([{ path: '/api/v1/users?search=union%20select', status }]);
    expect(events[0]?.severity).toBe('suspicious');
    expect(classes(events)).toEqual(['medium']);
  });

  it('keeps the matches and the earlier sign-in at the top of a joined alert', () => {
    const events = run([
      { path: LOGIN, method: 'POST' },
      { path: '/api/v1/admin/..%2F..%2Fetc%2Fpasswd', status: 403 },
    ]);
    const joined = events.at(-1);
    expect(joined?.rawEvidence['kind']).toBe('attack-signature+unexpected-admin-access');
    expect(toEvidenceView(joined?.rawEvidence)?.matches.length).toBeGreaterThan(0);
    expect(toEvidenceView(joined?.rawEvidence)?.probeFamily?.id).toBe('generic-lfi');
    expect(readPriorSuccess(joined?.rawEvidence).signedInAt).not.toBeNull();
  });
});

describe('sign-in failures', () => {
  const failed = { path: LOGIN, method: 'POST', status: 401 };
  const success = { path: LOGIN, method: 'POST' };

  it('ignores five typos, or five people behind one address', () => {
    expect(run([...times(5, failed), success], 150_000).map((e) => e.summary)).toEqual([]);
  });

  it.each([401, 429])('groups a flood of %i answers into one medium alert', (status) => {
    const events = run(times(500, { ...failed, status }), 200);
    expect(kinds(events)).toEqual(['login-failure-flood']);
    expect(classes(events)).toEqual(['medium']);
    expect(events[0]?.rawEvidence['outcome']).toBe(status === 429 ? 'rate-limited' : 'refused');
  });

  it('stays quiet at 49', () => {
    expect(run(times(49, failed))).toEqual([]);
  });
});

describe('ordinary text', () => {
  it.each([
    search('union membership how to select a representative'),
    search('the European Union will select new members'),
    search('credit union: which should I select?'),
    search('order food or 1 = 1 pizza'),
    search('javascript: the good parts'),
    search('JavaScript: how do closures work'),
    search('docker /bin/sh not found'),
    search('#!/bin/bash script help'),
    search('bash ${VAR:-default} syntax'),
    search('import path ../../utils/helpers'),
    '/threads/sql-union-vs-select-explained',
    '/api/v1/models?fields=name|id|provider',
    '/api/v1/x?callbackUrl=https%3A%2F%2Fclaw.local%2Fdashboard',
  ])('raises nothing for %s', (path) => {
    expect(run([{ path }])).toEqual([]);
  });
});

describe('payload variants', () => {
  it.each([
    "/api/v1/x?id=1'%20OR%20'a'='a",
    "/api/v1/x?id=1'%20OR%20''='",
    '/api/v1/x?id=1%20OR%202=2--',
    "/api/v1/x?id=admin'--",
    '/api/v1/x?id=1%20/*!50000UNION*//*!50000SELECT*/1',
    '/api/v1/x?id=-1+union+select+1,2,3',
    '/api/v1/x?id=1;SELECT%20pg_sleep(10)--',
    "/api/v1/x?id=1'||pg_sleep(5)--",
    "/api/v1/x?id=1'%20WAITFOR%20DELAY%20'0:0:5'--",
    '/api/v1/x?id=1%20ORDER%20BY%2010--',
    "/api/v1/x?id=1'%20AND%20extractvalue(1,concat(0x7e,version()))--",
    '/api/v1/x?id=(SELECT%20version())',
    '/api/v1/x?id=1;%20TRUNCATE%20TABLE%20users--',
    '/api/v1/x?id=1;%20DELETE%20FROM%20users--',
    '/api/v1/x?h=127.0.0.1%7Cid',
    '/api/v1/x?h=127.0.0.1%0Aid',
    '/api/v1/x?h=127.0.0.1;ls%20-la',
    '/api/v1/x?h=%26%26sleep%2010',
    '/api/v1/x?h=|sleep+10|',
    '/api/v1/x?h=;busybox%20nc%2010.0.0.1',
    '/api/v1/x?h=;echo%20cHduZWQ=|base64%20-d|sh',
    '/api/v1/x?h=;python3%20-c%20%27import%20os%27',
    '/api/v1/x?h=;env',
    '/api/v1/x?cmd=cat%20/etc/passwd',
    '/api/v1/x?url=http://2130706433/',
    '/api/v1/x?url=http://0x7f000001/',
    '/api/v1/x?url=http://172.18.0.2:5432/',
    '/api/v1/x?callback=http://localhost:4001/api/v1/internal',
    '/api/v1/x?webhook=http://redis:6379/',
    '/search?q=%3Cbody%20onpageshow=alert(1)%3E',
    '/search?q=%3Cdetails%20open%20ontoggle=alert(1)%3E',
    '/search?q=%22%20autofocus%20onfocus=alert(1)%20x=%22',
    '/search?q=%3Ciframe%20srcdoc=%26lt;x%3E',
    '/search?q=%26%2360;script%3E',
    '/search?q=%3Cobject%20data=data:text/html;base64,PHNjcmlwdD4%3E',
    '/api/v1/files/..;/..;/actuator/env',
    '/?class.module.classLoader.resources.context.parent.pipeline.first.pattern=x',
    '/?x=%24%7B%3A%3A-j%7Dndi',
  ])('reports %s', (path) => {
    expect(String(kinds(run([{ path }]))[0])).toMatch(/^attack-/);
  });
});

describe('secret files that were served', () => {
  it.each([
    '/%252eenv',
    '/.env;.js',
    '/.env%20',
    '/api/v1/.env',
    '/.git',
    '/.htpasswd',
    '/.npmrc',
    '/.docker/config.json',
    '/.bash_history',
    '/.DS_Store',
    '/backup.zip',
    '/backup.tar.gz',
    '/dump.rdb',
    '/database.sqlite',
    '/server.key',
    '/private.pem',
    '/credentials.json',
    '/secrets.json',
    '/config.json',
    '/docker-compose.yml',
    '/package.json',
    '/actuator/env',
    '/server-status',
  ])('raises probe-succeeded for %s', (path) => {
    expect(kinds(run([{ path }]))).toContain('probe-succeeded');
  });

  // Everything the website really answers 200 with.
  it.each([
    '/robots.txt',
    '/sitemap.xml',
    '/sitemaps/threads-1.xml',
    '/feed.xml',
    '/rss.xml',
    '/feeds/threads.xml',
    '/llms.txt',
    '/ads.txt',
    '/manifest.webmanifest',
    '/sw.js',
    '/offline.html',
    '/discovery.xsl',
    '/f97f50a25a734944bee9b54602a6ad0a.txt',
    '/favicon.ico',
    '/.well-known/security.txt',
    '/_next/static/chunks/app/config.json',
    '/api/health',
    '/api/v1/files/1/download/package.json',
    '/api/v1/files/backup.zip',
    '/api/v1/health',
  ])('leaves %s alone', (path) => {
    expect(isSecretPath(path)).toBe(false);
  });
});

describe('a disguised admin path', () => {
  it.each(['//api/v1/admin/billing', '/API/V1/ADMIN/billing', '/api/v1/%61dmin/billing'])(
    'is still an admin path: %s',
    (path) => {
      expect(kinds(run([{ path, status: 403 }]))).toEqual(['unexpected-admin-access']);
    },
  );
});

describe('context on every web alert', () => {
  it('says on a probe and a sweep whether the address had signed in', () => {
    const signedIn = { path: LOGIN, method: 'POST' };
    const missing = Array.from({ length: 20 }, (_, i) => ({ path: `/gone-${i}`, status: 404 }));
    const events = run([signedIn, ...missing, { path: '/backup.zip' }]);
    expect(kinds(events)).toEqual(['path-sweep', 'probe-succeeded']);
    for (const event of events) {
      expect(readPriorSuccess(event.rawEvidence).signedInAt).not.toBeNull();
    }
    expect(events[0]?.rawEvidence['outcome']).toBe('not-found');
  });

  it('names a research scanner and changes nothing else', () => {
    const [tagged] = run([{ path: '/@fs/etc/passwd', status: 404, ip: '162.142.125.7' }]);
    const [plain] = run([{ path: '/@fs/etc/passwd', status: 404 }]);
    expect(evidenceOf(tagged)['researchScanner']).toBe('Censys');
    expect(evidenceOf(plain)['researchScanner']).toBeUndefined();
    expect(tagged?.severity).toBe(plain?.severity);
  });
});

describe('response size of a served injection', () => {
  const ordinary = times(6, { path: '/api/v1/items?id=1', bytes: 900 });
  const injected = '/api/v1/items?id=1+union+select+password';

  it('says when the answer is far bigger than usual', () => {
    const event = run([...ordinary, { path: injected, bytes: 90_000 }]).at(-1);
    expect(evidenceOf(event)['responseSize']).toMatchObject({ usualBytes: 900, larger: true });
    expect(event?.summary).toContain('far more than the usual 900');
  });

  it('says when it is the usual size', () => {
    const event = run([...ordinary, { path: injected, bytes: 950 }]).at(-1);
    expect(evidenceOf(event)['responseSize']).toMatchObject({ larger: false });
  });

  it('says when nothing is known about the path', () => {
    const [event] = run([{ path: injected }]);
    expect(evidenceOf(event)['responseSize']).toMatchObject({ usualBytes: null });
  });

  it('keeps a bounded number of paths', () => {
    const baseline = new ResponseSizeBaseline();
    for (let i = 0; i < 5_000; i += 1) {
      const line = parseNginxAccessLine(accessLine({ path: `/p/${i}` }, START));
      if (line) baseline.learn(line);
    }
    expect(baseline.trackedPaths).toBe(2_000);
  });
});
