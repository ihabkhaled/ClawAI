import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';

// Two edge configs describe one edge: infra/nginx/locations.conf (single host) and
// infra/nginx/nginx.distributed.conf.template (split hosts). They drifted before (2026-12-03 audit): the
// admin billing and payment-gateway body caps stood only in locations.conf, and a scan-backed route had no
// read timeout, so a scanner outage was a 504 instead of the service's 503 ANTIVIRUS_UNAVAILABLE.
// This test keeps (1) every body cap equal in both files and (2) every route that waits on the scan
// above the scan deadline.

const readConfig = (path) =>
  readFile(new URL(`../../infra/nginx/${path}`, import.meta.url), 'utf8');

// file-service CLAMAV_SCAN_DEADLINE_MS (apps/claw-file-service/src/common/constants/clamav.constants.ts).
const CLAMD_DEADLINE_SECONDS = 90;
const MARGIN_SECONDS = 10;

/** Strips comments, then returns every `location` block with the directives written directly in it. */
function locationBlocks(source) {
  const text = source
    .split(/\r?\n/u)
    .map((line) => line.replace(/(^|\s)#.*$/u, ''))
    .join('\n');
  const blocks = new Map();
  const open = /location\s+((?:=|~\*?|\^~)\s+)?("[^"]+"|\S+)\s*\{/gu;
  let match;
  while ((match = open.exec(text)) !== null) {
    let depth = 1;
    let index = open.lastIndex;
    let body = '';
    while (depth > 0 && index < text.length) {
      const char = text[index];
      if (char === '{') depth += 1;
      if (char === '}') depth -= 1;
      if (depth === 1 && char !== '}') body += char;
      index += 1;
    }
    const key = `${(match[1] ?? '').trim()} ${match[2]}`.trim();
    blocks.set(key, body);
  }
  return blocks;
}

const directive = (body, name) => {
  const found = new RegExp(String.raw`(?:^|[;\s])${name}\s+([^;\s]+)\s*;`, 'u').exec(body);
  return found === null ? null : found[1];
};

const toSeconds = (value) => {
  const found = /^(\d+)(ms|s|m|h)?$/u.exec(value ?? '');
  assert.ok(found, `unreadable time value ${String(value)}`);
  const unit = { ms: 0.001, s: 1, m: 60, h: 3600 }[found[2] ?? 's'];
  return Number(found[1]) * unit;
};

const toBytes = (value) => {
  const found = /^(\d+)([kKmMgG])?$/u.exec(value ?? '');
  assert.ok(found, `unreadable size ${String(value)}`);
  const unit = { k: 1024, m: 1024 ** 2, g: 1024 ** 3 }[(found[2] ?? '').toLowerCase()] ?? 1;
  return Number(found[1]) * unit;
};

const loadBoth = async () => {
  const [locations, distributed] = await Promise.all([
    readConfig('locations.conf'),
    readConfig('nginx.distributed.conf.template'),
  ]);
  return { locations: locationBlocks(locations), distributed: locationBlocks(distributed) };
};

// The only workspace routes that answer after executeWriteAction (a scanned Drive, OneDrive or SharePoint
// upload step runs inside the request). Action approve and bulk approve execute after the answer, and the
// AI-action approval queue never executes.
const CHAIN_EXECUTE_ROUTE = '~ ^/api/v1/workspace/chains/[^/]+/(run|runs/[^/]+/resume)/?$';

// Routes whose request waits on the scan before it answers. Live (15 s), the Highlight chunk (the check runs
// in the worker, after the request) and the internal routes (404 at the edge) never wait the 90 s.
const SCAN_BACKED_ROUTES = [
  '/api/v1/files',
  '/api/v1/artifacts',
  '/api/v1/plugins',
  '/api/v1/workspace/actions',
  CHAIN_EXECUTE_ROUTE,
];

test('every scan-backed route outlasts the 90 s ClamAV deadline in both edge configs', async () => {
  const configs = await loadBoth();
  for (const [name, blocks] of Object.entries(configs)) {
    for (const route of SCAN_BACKED_ROUTES) {
      const body = blocks.get(route);
      assert.notEqual(body, undefined, `${name} has no location ${route}`);
      const seconds = toSeconds(directive(body, 'proxy_read_timeout') ?? '60s');
      assert.ok(
        seconds >= CLAMD_DEADLINE_SECONDS + MARGIN_SECONDS,
        `${name}: ${route} reads for ${String(seconds)} s, below the ${String(CLAMD_DEADLINE_SECONDS)} s scan deadline + margin`,
      );
    }
  }
});

test('the chain run and resume location matches those two routes and proxies to workspace', async () => {
  const configs = await loadBoth();
  const pattern = new RegExp(CHAIN_EXECUTE_ROUTE.slice(2), 'u');
  for (const uri of [
    '/api/v1/workspace/chains/c1/run',
    '/api/v1/workspace/chains/c1/runs/r1/resume',
  ]) {
    assert.match(uri, pattern);
  }
  for (const uri of [
    '/api/v1/workspace/chains',
    '/api/v1/workspace/chains/draft-from-nl',
    '/api/v1/workspace/chains/c1/runs',
  ]) {
    assert.doesNotMatch(uri, pattern);
  }
  for (const blocks of Object.values(configs)) {
    const body = blocks.get(CHAIN_EXECUTE_ROUTE);
    const generic = blocks.get('/api/v1/workspace');
    assert.notEqual(body, undefined);
    assert.equal(directive(body, 'proxy_pass'), directive(generic, 'proxy_pass'));
    const upstream = (value) => /set\s+(\$\S+\s+[^;]+);/u.exec(value)?.[1];
    assert.equal(upstream(body), upstream(generic));
  }
});

// Confirming a delivery reads the file (metadata, then content), scans it and uploads it in one request. The
// pending id is spent first, so a 504 here makes the user ask again and the file is sent twice.
const DELIVERY_CONFIRM_ROUTE = '~ ^/api/v1/workspace/deliveries/[^/]+/confirm/?$';

test('a delivery confirm outlasts every step it runs, at the highest timeout an admin can set', async () => {
  const readDelivery = (path) =>
    readFile(new URL(`../../apps/claw-workspace-service/src/${path}`, import.meta.url), 'utf8');
  const settings = await readDelivery('modules/tunable-settings/settings/delivery.settings.ts');
  const scan = await readDelivery('common/constants/file-scan-client.constants.ts');
  const maxStep = /'delivery\.timeout_seconds',[^}]*?\bmax: (\d+),/u.exec(settings);
  const scanMs = /FILE_SCAN_TIMEOUT_MS = ([\d_]+);/u.exec(scan);
  assert.ok(maxStep && scanMs, 'the delivery timeouts moved: read them from their new place');
  // Metadata read, content read and upload take the setting; the scan has its own limit.
  const longest = 3 * Number(maxStep[1]) + Number(scanMs[1].replaceAll('_', '')) / 1000;
  const pattern = new RegExp(DELIVERY_CONFIRM_ROUTE.slice(2), 'u');
  assert.match('/api/v1/workspace/deliveries/d1/confirm', pattern);
  for (const uri of ['/api/v1/workspace/deliveries', '/api/v1/workspace/deliveries/d1']) {
    assert.doesNotMatch(uri, pattern);
  }
  for (const [name, blocks] of Object.entries(await loadBoth())) {
    const body = blocks.get(DELIVERY_CONFIRM_ROUTE);
    assert.notEqual(body, undefined, `${name} has no location for a delivery confirm`);
    const seconds = toSeconds(directive(body, 'proxy_read_timeout') ?? '60s');
    assert.ok(
      seconds >= longest + MARGIN_SECONDS,
      `${name}: a delivery confirm reads for ${String(seconds)} s, its steps can take ${String(longest)} s`,
    );
    const generic = blocks.get('/api/v1/workspace');
    const upstream = (value) => /set\s+(\$\S+\s+[^;]+);/u.exec(value)?.[1];
    assert.equal(upstream(body), upstream(generic));
    assert.equal(directive(body, 'proxy_pass'), directive(generic, 'proxy_pass'));
  }
});

test('the artifacts publish route has the body and send timeouts of the files route', async () => {
  const { locations, distributed } = await loadBoth();
  for (const blocks of [locations, distributed]) {
    assert.equal(directive(blocks.get('/api/v1/artifacts'), 'client_body_timeout'), '120s');
  }
  assert.equal(directive(distributed.get('/api/v1/artifacts'), 'proxy_send_timeout'), '300s');
});

test('a body cap is the same in both edge configs, and the contact form is capped', async () => {
  const { locations, distributed } = await loadBoth();
  for (const [key, body] of locations) {
    const cap = directive(body, 'client_max_body_size');
    if (cap === null || !distributed.has(key)) continue;
    assert.equal(
      toBytes(directive(distributed.get(key), 'client_max_body_size')),
      toBytes(cap),
      `location ${key}: locations.conf caps ${cap}, the distributed template differs`,
    );
  }
  for (const [name, blocks] of Object.entries({ locations, distributed })) {
    // The contact form allows a 5000-character message: up to ~15 KB as CJK, so it gets 32k.
    for (const [key, cap] of [
      ['= /api/v1/feedback/public', '16k'],
      ['= /api/contact', '32k'],
    ]) {
      assert.equal(
        directive(blocks.get(key) ?? '', 'client_max_body_size'),
        cap,
        `${name}: ${key} must cap its body at ${cap}`,
      );
    }
  }
});

test('the admin billing and payment-gateway caps stand in both edge configs', async () => {
  const { locations, distributed } = await loadBoth();
  for (const blocks of [locations, distributed]) {
    for (const route of ['/api/v1/admin/billing', '/api/v1/admin/payment-gateways']) {
      assert.equal(directive(blocks.get(route), 'client_max_body_size'), '256k');
    }
  }
});

test('the contact route carries the frontend catch-all proxy settings', async () => {
  const { locations, distributed } = await loadBoth();
  for (const blocks of [locations, distributed]) {
    const contact = blocks.get('= /api/contact');
    const catchAll = blocks.get('/');
    assert.notEqual(contact, undefined);
    // Every proxy_set_header and the upstream of the catch-all, restated (any one drops the inherited ones).
    const headers = (body) =>
      [...body.matchAll(/proxy_set_header\s+([^;]+);/gu)].map((m) => m[1].replace(/\s+/gu, ' '));
    assert.deepEqual(headers(contact), headers(catchAll));
    assert.equal(directive(contact, 'proxy_pass'), directive(catchAll, 'proxy_pass'));
    assert.equal(
      directive(contact, 'proxy_read_timeout'),
      directive(catchAll, 'proxy_read_timeout'),
    );
  }
});

// Completing a chunked upload assembles, scans and stores the file in one request, and the client learns the file
// id from that answer alone: a 504 leaves a stored file nobody holds. Clients wait up to 180 s, so it reads longer.
const UPLOAD_COMPLETE_ROUTE = '~ ^/api/v1/files/upload/chunked/[^/]+/complete/?$';
const UPLOAD_CLIENT_WAIT_SECONDS = 180;

test('a chunked upload complete outlasts the client that waits for it', async () => {
  const pattern = new RegExp(UPLOAD_COMPLETE_ROUTE.slice(2), 'u');
  assert.match('/api/v1/files/upload/chunked/u1/complete', pattern);
  for (const uri of [
    '/api/v1/files/upload/chunked/init',
    '/api/v1/files/upload/chunked/u1/status',
    '/api/v1/files/upload/chunked/u1/chunks/0',
  ]) {
    assert.doesNotMatch(uri, pattern);
  }
  for (const [name, blocks] of Object.entries(await loadBoth())) {
    const body = blocks.get(UPLOAD_COMPLETE_ROUTE);
    assert.notEqual(body, undefined, `${name} has no location for a chunked upload complete`);
    const seconds = toSeconds(directive(body, 'proxy_read_timeout') ?? '60s');
    assert.ok(
      seconds >= UPLOAD_CLIENT_WAIT_SECONDS + 30,
      `${name}: a chunked upload complete reads for ${String(seconds)} s, the client waits ${String(UPLOAD_CLIENT_WAIT_SECONDS)} s`,
    );
    // Same upstream as the rest of the files routes.
    const generic = blocks.get('/api/v1/files');
    const upstream = (value) => /set\s+(\$\S+\s+[^;]+);/u.exec(value)?.[1];
    assert.equal(upstream(body), upstream(generic));
    assert.equal(directive(body, 'proxy_pass'), directive(generic, 'proxy_pass'));
  }
});
