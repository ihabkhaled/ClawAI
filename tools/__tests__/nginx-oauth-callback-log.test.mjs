import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// Google or TikTok sends the browser to /highlights/{youtube,tiktok}/callback?code=...&state=... and
// the frontend then 308s it to the locale-prefixed path with the same query. That query must reach no log: not the
// access log (claw_edge records the request line and the Referer), not through the 429 named
// location, not through the Referer of the page's own requests, and not the Next dev server's log.
// The behaviour is proved in a throwaway container by nginx-edge-docker.test.mjs.

const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');

const LOCALES = [
  ...read('packages/shared-types/src/enums/locale.enum.ts').matchAll(/= '([a-z]{2})',/gu),
].map((match) => match[1]);

const routesOf = (provider) => [
  `/highlights/${provider}/callback`,
  ...LOCALES.map((locale) => `/${locale}/highlights/${provider}/callback`),
];
const ROUTES = [...routesOf('youtube'), ...routesOf('tiktok')];

/** The block that starts at the line holding `head`, braces balanced (quoted braces ignored). */
function block(text, head) {
  const start = text.indexOf(head);
  assert.ok(start >= 0, `${head} is missing`);
  let depth = 0;
  for (let index = start + head.length - 1; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1;
    if (text[index] === '}') depth -= 1;
    if (depth === 0) return text.slice(start, index + 1);
  }
  return assert.fail(`${head} is not closed`);
}

const EDGES = [
  {
    name: 'locations.conf',
    routes: 'infra/nginx/locations.conf',
    formats: 'infra/nginx/nginx.conf',
  },
  {
    name: 'nginx.distributed.conf.template',
    routes: 'infra/nginx/nginx.distributed.conf.template',
    formats: 'infra/nginx/nginx.distributed.conf.template',
  },
];

const LOCATION_HEAD = /location ~\* "([^"]*highlights[^"]*callback[^"]*)" \{/u;

test('there are 13 locales', () => {
  assert.equal(LOCALES.length, 13);
});

for (const edge of EDGES) {
  const routes = read(edge.routes);
  const found = LOCATION_HEAD.exec(routes);

  test(`${edge.name}: one location takes the callback with and without every locale prefix`, () => {
    assert.ok(found, 'the callback location is missing');
    const pattern = new RegExp(found[1], 'iu');
    for (const route of ROUTES) {
      assert.match(route, pattern, route);
      assert.match(`${route}/`, pattern, `${route}/`);
    }
    assert.match('/EN/Highlights/YouTube/Callback', pattern);
    for (const other of ['/highlights', '/en/highlights/new', '/api/v1/highlights/jobs']) {
      assert.doesNotMatch(other, pattern, other);
    }
  });

  test(`${edge.name}: the callback logs a fixed path, quiets the error log and sends no referrer`, () => {
    const location = block(routes, found?.[0] ?? 'the callback location');
    assert.match(location, /access_log \/var\/log\/nginx\/access\.log claw_oauth;/u);
    assert.match(location, /error_log \/var\/log\/nginx\/error\.log crit;/u);
    assert.match(location, /add_header Referrer-Policy "no-referrer" always;/u);
    assert.match(location, /proxy_hide_header Referrer-Policy;/u);
    assert.match(location, /add_header Cache-Control "no-store" always;/u);
    // A location with any add_header or proxy_hide_header inherits none: the rest is restated.
    for (const header of ['X-Content-Type-Options', 'X-Frame-Options']) {
      assert.match(location, new RegExp(`proxy_hide_header ${header};`, 'u'));
      assert.match(location, new RegExp(`add_header ${header} `, 'u'));
    }
    assert.match(location, /add_header Permissions-Policy /u);
    assert.match(location, /proxy_set_header X-Real-IP\s+\$remote_addr;/u);
    // An internal redirect logs where it ENDS: every error_page here must end in a quiet location.
    const pages = [...location.matchAll(/error_page [^;]*?(\S+);/gu)].map((match) => match[1]);
    assert.deepEqual(pages, ['@claw_429_oauth']);
    assert.doesNotMatch(location, /proxy_intercept_errors/u);
  });

  test(`${edge.name}: a refused (429) callback is logged with the fixed path too`, () => {
    const named = block(routes, 'location @claw_429_oauth {');
    assert.match(named, /access_log \/var\/log\/nginx\/access\.log claw_oauth;/u);
    assert.match(named, /error_log \/var\/log\/nginx\/error\.log crit;/u);
    assert.match(named, /add_header Referrer-Policy "no-referrer" always;/u);
    assert.match(named, /"code":"EDGE_RATE_LIMITED"/u);
  });

  test(`${edge.name}: the claw_oauth format holds no query, request line or referer`, () => {
    const format = /log_format claw_oauth ([\s\S]*?);\n/u.exec(read(edge.formats))?.[1];
    assert.ok(format, 'log_format claw_oauth is missing');
    const variables = [...format.matchAll(/\$([a-z_0-9]+)/gu)].map((match) => match[1]);
    assert.deepEqual(variables, [
      'remote_addr',
      'remote_user',
      'time_local',
      'request_method',
      'server_protocol',
      'status',
      'body_bytes_sent',
      'http_user_agent',
      'request_id',
      'request_time',
      'upstream_status',
      'upstream_addr',
      'host',
      'request_length',
      'claw_scanner_probe',
      'limit_req_status',
      'claw_crawler_claimed',
      'claw_crawler_verdict',
    ]);
    assert.match(format, /\/highlights\/oauth\/callback \$server_protocol" '/u);
  });
}

test('the Next dev server does not log the callback query', async () => {
  const config = read('apps/claw-frontend/next.config.mjs');
  const source = /incomingRequests:\s*\{\s*ignore:\s*\[\/(.+?)\/([a-z]*)\]/u.exec(config);
  assert.ok(source, 'logging.incomingRequests.ignore is missing in next.config.mjs');
  const ignore = new RegExp(source[1], source[2]);
  for (const route of ROUTES) assert.match(`${route}?code=a&state=b`, ignore, route);
  for (const other of ['/en/highlights', '/en/chat?x=/highlights']) {
    assert.doesNotMatch(other, ignore, other);
  }
});
