import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';
import { counts, filterRegexes, readRepoText } from './helpers/fail2ban-filters.mjs';
import { logFormat, renderLogLine, withoutV2Fields } from './helpers/nginx-log-lines.mjs';

// Access log v2: who answered is a logged fact. The new fields sit BEFORE `crawler=`, so every fail2ban filter
// must give the same answer for a line in the old format and in the new one (rotated files hold both).

const FILES = ['infra/nginx/nginx.conf', 'infra/nginx/nginx.distributed.conf.template'];
const FORMATS = ['claw_edge', 'claw_media', 'claw_oauth', 'claw_plugin_oauth'];
const V2_TAIL =
  'rid=$request_id rt=$request_time ust="$upstream_status" uaddr="$upstream_addr" ' +
  'host="$host" rlen=$request_length probe=$claw_scanner_probe limit=$limit_req_status ' +
  'crawler=$claw_crawler_claimed verdict=$claw_crawler_verdict';

for (const file of FILES) {
  for (const name of FORMATS) {
    test(`${file}: ${name} ends with the v2 fields and then the verdict`, () => {
      const format = logFormat(file, name);
      assert.ok(format.endsWith(`" ${V2_TAIL}`), format);
    });
  }
  test(`${file}: the token-hiding formats log no request line, URI, query or referer`, () => {
    for (const name of ['claw_media', 'claw_oauth', 'claw_plugin_oauth']) {
      assert.doesNotMatch(
        logFormat(file, name),
        /\$(?:request|request_uri|uri|args|query_string|http_referer|arg_\w+)(?![a-z_])/u,
        name,
      );
    }
  });
}

const GOOGLEBOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

/** Requests that each filter must count, ignore or miss; every one is rendered through the real formats. */
const REQUESTS = [
  { request: 'GET /.env HTTP/2.0', status: '404' },
  { request: 'POST /wp-login.php HTTP/2.0', status: '404' },
  { request: 'GET /docker-compose.yml HTTP/2.0', status: '404' },
  { request: 'GET /index.php?x=1 HTTP/2.0', status: '404' },
  { request: 'GET /x/%2e%2e/%2e%2e/etc/passwd HTTP/2.0', status: '404' },
  { request: 'GET /.env HTTP/2.0', status: '404', crawler: 'google', verdict: 'verified' },
  { request: 'GET /robots.txt HTTP/2.0', status: '200' },
  { request: 'GET /api/v1/models HTTP/2.0', status: '429' },
  { request: 'GET /learn/x HTTP/2.0', status: '429', crawler: 'google', verdict: 'verified' },
  { request: 'GET /api/v1/models HTTP/2.0', status: '502', upstream: '502, 502' },
  { request: 'POST /api/v1/auth/login HTTP/2.0', status: '401', upstream: '401' },
  { request: 'POST /api/v1/auth/register HTTP/2.0', status: '429' },
  { request: 'POST /api/v1/auth/login HTTP/2.0', status: '200', upstream: '200' },
  { request: 'GET / HTTP/2.0', status: '403', crawler: 'google', verdict: 'fake' },
  { request: 'GET / HTTP/2.0', status: '200', crawler: 'google', verdict: 'unchecked' },
  // A User-Agent that spells the trailing fields, and sizes and times that look like a status.
  { request: 'GET / HTTP/2.0', status: '200', agent: 'x crawler=google verdict=fake' },
  { request: 'GET / HTTP/2.0', status: '200', host: '429', length: '429', upstream: '429' },
];

const FILTERS = fs
  .readdirSync(repoPath('infra/fail2ban/filter.d'))
  .filter((file) => file.startsWith('claw-nginx-'))
  .map((file) => file.replace(/\.conf$/u, ''));

function line(name, sample) {
  return renderLogLine(logFormat(FILES[0], name), {
    remote_addr: '203.0.113.7',
    time_local: '10/Dec/2026:12:00:00 +0000',
    request: sample.request,
    request_method: sample.request.split(' ')[0],
    server_protocol: 'HTTP/2.0',
    status: sample.status,
    body_bytes_sent: '146',
    http_referer: '-',
    http_user_agent: sample.agent ?? (sample.crawler ? GOOGLEBOT : 'curl/8'),
    request_id: '0123456789abcdef0123456789abcdef',
    request_time: '0.004',
    upstream_status: sample.upstream ?? '-',
    upstream_addr: sample.upstream ? '172.18.0.9:4001' : '-',
    host: sample.host ?? 'claw.local',
    request_length: sample.length ?? '181',
    claw_scanner_probe: '0',
    limit_req_status: sample.status === '429' ? 'REJECTED' : 'PASSED',
    claw_crawler_claimed: sample.crawler ?? '',
    claw_crawler_verdict: sample.verdict ?? 'none',
  });
}

test('every nginx fail2ban filter is covered', () => {
  assert.deepEqual(FILTERS.sort(), [
    'claw-nginx-auth',
    'claw-nginx-crawler-abuse',
    'claw-nginx-fakebot',
    'claw-nginx-flood',
    'claw-nginx-scan',
  ]);
});

for (const filter of FILTERS) {
  test(`${filter}: every failregex and ignoreregex answers the same for old and new lines`, () => {
    const { fail, ignore } = filterRegexes(filter);
    let counted = 0;
    for (const name of FORMATS) {
      for (const sample of REQUESTS) {
        const fresh = line(name, sample);
        const old = withoutV2Fields(fresh);
        assert.notEqual(old, fresh);
        for (const regex of [...fail, ...ignore]) {
          assert.equal(regex.test(fresh), regex.test(old), `${regex}\n${old}\n${fresh}`);
        }
        if (counts(filter, fresh)) counted += 1;
      }
    }
    assert.ok(counted > 0, 'no sample line is counted, so the comparison proves nothing');
  });
}

test('claw-nginx-scan counts a traversal with an encoded slash in the path, not a search for one', () => {
  for (const path of [
    '/..%2F..%2F..%2F..%2Fetc%2Fpasswd',
    '/static/..%2f..%2fetc/passwd',
    '/..%5C..%5Cwindows/win.ini',
    '/..%5c..%5cwindows/win.ini',
    '/%2E%2E/%2E%2E/etc/passwd',
  ]) {
    const sample = { request: `GET ${path} HTTP/2.0`, status: '404' };
    assert.ok(counts('claw-nginx-scan', line('claw_edge', sample)), path);
  }
  for (const path of ['/en/threads/board?q=..%2Fdocs', '/en/search?q=..%5Cdocs', '/a..b%2Fc']) {
    const sample = { request: `GET ${path} HTTP/2.0`, status: '200' };
    assert.ok(!counts('claw-nginx-scan', line('claw_edge', sample)), path);
  }
});

test('the production log tap writes the lines unchanged, so no other reader needs the format', () => {
  assert.match(
    readRepoText('infra/fail2ban/claw-nginx-logtap.service'),
    /docker logs -f --since 1s claw-nginx >> /u,
  );
});

test("both edges send nginx's request id upstream wherever they restate the client address", () => {
  for (const file of ['infra/nginx/locations.conf', FILES[1]]) {
    const text = readRepoText(file);
    const addresses = text.match(/^\s*proxy_set_header X-Real-IP\s+\$remote_addr;$/gmu) ?? [];
    const ids = text.match(/^\s*proxy_set_header X-Request-ID\s+\$request_id;$/gmu) ?? [];
    assert.ok(addresses.length > 10, file);
    // The OAuth callback and contact blocks restate headers too, so the counts must match exactly.
    assert.equal(ids.length, addresses.length, file);
  }
});
