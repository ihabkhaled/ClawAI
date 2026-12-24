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

// The platform sign-in callback of the plugin service (GitHub, Notion, ...): the browser arrives with
// /api/v1/plugins/oauth/callback?code=...&state=... straight on the API route, so the same protection applies there,
// with its own format (the fixed path is the API one) and its own 429 location.
const PLUGIN_ROUTE = '/api/v1/plugins/oauth/callback';
const PLUGIN_HEAD = 'location ^~ /api/v1/plugins/oauth/callback {';
const SHARED_VARIABLES = [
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
];

for (const edge of EDGES) {
  const routes = read(edge.routes);

  test(`${edge.name}: the plugin callback is a prefix location that beats the plain plugin prefix`, () => {
    assert.ok(routes.includes(PLUGIN_HEAD), 'the plugin callback location is missing');
    // `^~` stops the regex search, and it is a longer prefix than /api/v1/plugins, so it wins over both.
    assert.ok(PLUGIN_ROUTE.startsWith('/api/v1/plugins'));
    assert.ok(
      routes.indexOf(PLUGIN_HEAD) < routes.indexOf('location /api/v1/plugins {'),
      'the callback location is declared before the plain prefix, so a reader sees it first',
    );
  });

  test(`${edge.name}: the plugin callback logs a fixed path, quiets the error log and sends no referrer`, () => {
    const location = block(routes, PLUGIN_HEAD);
    assert.match(location, /access_log \/var\/log\/nginx\/access\.log claw_plugin_oauth;/u);
    assert.match(location, /error_log \/var\/log\/nginx\/error\.log crit;/u);
    assert.match(location, /add_header Referrer-Policy "no-referrer" always;/u);
    assert.match(location, /proxy_hide_header Referrer-Policy;/u);
    assert.match(location, /add_header Cache-Control "no-store" always;/u);
    for (const header of ['X-Content-Type-Options', 'X-Frame-Options']) {
      assert.match(location, new RegExp(`proxy_hide_header ${header};`, 'u'));
      assert.match(location, new RegExp(`add_header ${header} `, 'u'));
    }
    assert.match(location, /add_header Permissions-Policy /u);
    assert.match(location, /proxy_pass \$(?:plugin_oauth_backend|backend);/u);
    // The server-level proxy headers are inherited only when this location sets none of its own.
    assert.doesNotMatch(location, /proxy_set_header/u);
    const pages = [...location.matchAll(/error_page [^;]*?(\S+);/gu)].map((match) => match[1]);
    assert.deepEqual(pages, ['@claw_429_plugin_oauth']);
    assert.doesNotMatch(location, /proxy_intercept_errors/u);
  });

  test(`${edge.name}: a refused (429) plugin callback is logged with the fixed path too`, () => {
    const named = block(routes, 'location @claw_429_plugin_oauth {');
    assert.match(named, /access_log \/var\/log\/nginx\/access\.log claw_plugin_oauth;/u);
    assert.match(named, /error_log \/var\/log\/nginx\/error\.log crit;/u);
    assert.match(named, /add_header Referrer-Policy "no-referrer" always;/u);
    assert.match(named, /"code":"EDGE_RATE_LIMITED"/u);
  });

  test(`${edge.name}: the claw_plugin_oauth format holds no query, request line or referer`, () => {
    const format = /log_format claw_plugin_oauth ([\s\S]*?);\n/u.exec(read(edge.formats))?.[1];
    assert.ok(format, 'log_format claw_plugin_oauth is missing');
    const variables = [...format.matchAll(/\$([a-z_0-9]+)/gu)].map((match) => match[1]);
    assert.deepEqual(variables, SHARED_VARIABLES);
    assert.match(
      format,
      /"\$request_method \/api\/v1\/plugins\/oauth\/callback \$server_protocol" '/u,
    );
    assert.match(format, / "-" "\$http_user_agent"/u);
  });
}

test('the plugin service scrubs the callback query from its own request log, on the route nginx guards', () => {
  const constant = /OAUTH_CALLBACK_PATH = '([^']+)'/u.exec(
    read('apps/claw-plugin-service/src/modules/oauth/constants/oauth.constants.ts'),
  )?.[1];
  assert.equal(constant, PLUGIN_ROUTE, 'the service route and the nginx route must be one path');
  const app = read('apps/claw-plugin-service/src/app/app.module.ts');
  assert.match(app, /serializers:\s*\{\s*req:\s*scrubRequestLog\s*\}/u);
  // The chat service and the frontend never receive this route (nginx sends it to the plugin service) and
  // log nothing of it: the frontend only builds the redirect URI string for the provider.
  assert.equal(
    fs.existsSync(
      repoPath('apps/claw-plugin-service/src/modules/oauth/__tests__/scrub-request-log.spec.ts'),
    ),
    true,
  );
});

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

// A block pasted into the comment at the top of the file still matches every pattern above, and nginx then refuses to
// start. Every log_format belongs inside http {}, and nothing but the main-context directives comes before it.
for (const file of ['infra/nginx/nginx.conf', 'infra/nginx/nginx.distributed.conf.template']) {
  test(`${file}: only main-context directives stand before http {}`, () => {
    const lines = read(file).split('\n');
    const http = lines.indexOf('http {');
    assert.ok(http > 0, 'http { is missing');
    const before = lines
      .slice(0, http)
      .filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));
    for (const line of before) {
      assert.match(
        line,
        /^(worker_|pid |error_log |user |events \{|\}|load_module |\s+(worker_|multi_accept|use ))/u,
      );
    }
  });
}
