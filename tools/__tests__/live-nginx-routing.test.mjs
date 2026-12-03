import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { URL } from 'node:url';

const readConfig = (path) =>
  readFile(new URL(`../../infra/nginx/${path}`, import.meta.url), 'utf8');

test('live route reaches live-service in both edge configs', async () => {
  const [locations, distributed] = await Promise.all([
    readConfig('locations.conf'),
    readConfig('nginx.distributed.conf.template'),
  ]);

  for (const config of [locations, distributed]) {
    assert.match(config, /location\s+\/api\/v1\/live\s*\{/u);
  }

  assert.match(locations, /set \$live_backend https:\/\/live-service:4022;/u);
  assert.match(distributed, /map \$host \$origin_live\s*\{ default "\$\{CLAW_LIVE_ORIGIN\}"; \}/u);
});

test('the session SSE stream and the HLS proxy are unbuffered and come before the generic prefix', async () => {
  const [locations, distributed] = await Promise.all([
    readConfig('locations.conf'),
    readConfig('nginx.distributed.conf.template'),
  ]);

  for (const config of [locations, distributed]) {
    const sse = config.search(/location\s+~\s+\^\/api\/v1\/live\/sessions\/\[\^\/\]\+\/stream\$/u);
    const hls = config.search(/location\s+~\s+\^\/api\/v1\/live\/streams\/\[\^\/\]\+\/hls\//u);
    const prefix = config.search(/location\s+\/api\/v1\/live\s*\{/u);
    assert.ok(sse >= 0 && hls >= 0 && prefix >= 0, 'all three live locations exist');
    assert.ok(sse < prefix && hls < prefix, 'regex locations sit before the generic prefix');

    for (const start of [sse, hls]) {
      const block = config.slice(start, config.indexOf('}', start));
      assert.match(block, /proxy_buffering off;/u);
      assert.match(block, /proxy_read_timeout \d+;/u);
    }
  }
});

test('the live internal routes stay closed at the edge', async () => {
  const locations = await readConfig('locations.conf');

  assert.match(locations, /location\s+\/api\/v1\/internal\/\s*\{\s*return 404;/u);
  assert.doesNotMatch(locations, /location\s+[^{]*\/internal\/live/u);
});

test('the highlight worker gateway is never routed, by either edge (ADR-237)', async () => {
  const [locations, distributed] = await Promise.all([
    readConfig('locations.conf'),
    readConfig('nginx.distributed.conf.template'),
  ]);

  for (const config of [locations, distributed]) {
    const code = config.replaceAll(/#.*$/gmu, '');
    assert.match(code, /location\s+\/api\/v1\/internal\/\s*\{\s*return 404;/u);
    assert.doesNotMatch(code, /highlight-worker/u);
    // No location of any kind names the internal prefix and proxies it to live-service.
    for (const match of code.matchAll(/location\s[^{]*internal[^{]*\{[^}]*\}/gu)) {
      assert.doesNotMatch(match[0], /live_backend|origin_live/u, match[0]);
    }
  }
});

test('the distributed example names the live origin', async () => {
  assert.match(await readConfig('.env.distributed.example'), /^CLAW_LIVE_ORIGIN=\S+$/mu);
});

test('the public plan-limits route is an exact match with a 30 s cache on success only (ADR-256)', async () => {
  const [locations, distributed] = await Promise.all([
    readConfig('locations.conf'),
    readConfig('nginx.distributed.conf.template'),
  ]);

  for (const config of [locations, distributed]) {
    const code = config.replaceAll(/#.*$/gmu, '');
    const start = code.search(/location\s+=\s+\/api\/v1\/highlights\/plans\s*\{/u);
    assert.ok(start >= 0, 'the exact-match location exists');
    // It must sit before the prefix that would otherwise take it, and the token media rules stay.
    assert.ok(start < code.search(/location\s+\/api\/v1\/highlights\/\s*\{/u));
    assert.match(code, /location\s+~\s+\^\/api\/v1\/highlights\/media\/\s*\{/u);
    assert.match(code, /location\s+~\s+\^\/api\/v1\/highlights\/jobs\/\[\^\/\]\+\/stream\$\s*\{/u);

    const open = code.indexOf('{', start);
    let depth = 0;
    let end = open;
    for (; end < code.length; end += 1) {
      if (code[end] === '{') depth += 1;
      if (code[end] === '}' && --depth === 0) break;
    }
    const body = code.slice(open, end + 1);
    // Read verbs only; a short public cache header with NO `always`, so an error is never cached.
    assert.match(body, /limit_except GET\s*\{\s*deny all;/u);
    assert.match(body, /add_header Cache-Control "public, max-age=30";/u);
    assert.doesNotMatch(body, /Cache-Control[^;]*always/u);
    assert.match(body, /proxy_hide_header Cache-Control;/u);
    // Restates every security header, because its own add_header drops the server-level ones.
    for (const header of [
      'X-Content-Type-Options "nosniff"',
      'X-Frame-Options "DENY"',
      'Referrer-Policy "strict-origin-when-cross-origin"',
    ]) {
      assert.ok(body.includes(`add_header ${header} always;`), header);
    }
    // No body cap, no stream, no media rules: it is a small cached GET.
    assert.doesNotMatch(body, /claw_media|proxy_buffering off|client_max_body_size/u);
  }
});

test('the edge cap of an upload chunk equals the service chunk size and its raw parser limit (ADR-259)', async () => {
  const constants = await readFile(
    new URL(
      '../../apps/claw-live-service/src/modules/highlights/upload/constants/highlight-upload.constants.ts',
      import.meta.url,
    ),
    'utf8',
  );
  assert.match(constants, /HIGHLIGHT_UPLOAD_CHUNK_BYTES = 4 \* 1024 \* 1024;/u);
  assert.match(constants, /HIGHLIGHT_UPLOAD_CHUNK_BODY_LIMIT = '4mb';/u);
  const locations = await readConfig('locations.conf');
  assert.match(locations, /client_max_body_size 4m;/u);
});

test('video-file upload chunks have their own larger body cap on that path only (ADR-254)', async () => {
  const [locations, distributed] = await Promise.all([
    readConfig('locations.conf'),
    readConfig('nginx.distributed.conf.template'),
  ]);

  for (const config of [locations, distributed]) {
    const code = config.replaceAll(/#.*$/gmu, '');
    const chunk = code.search(
      /location\s+~\s+\^\/api\/v1\/highlights\/uploads\/\[\^\/\]\+\/chunks\/\[0-9\]\+\$\s*\{/u,
    );
    const prefix = code.search(/location\s+\/api\/v1\/highlights\/\s*\{/u);
    assert.ok(chunk >= 0, 'the chunk location exists');
    assert.ok(chunk < prefix, 'it sits before the generic Highlight prefix');
    const block = code.slice(chunk, code.indexOf('client_max_body_size', chunk) + 40);
    assert.match(block, /limit_except POST\s*\{\s*deny all;/u);
    // Exactly one chunk (4 MiB, `HIGHLIGHT_UPLOAD_CHUNK_BYTES`): nginx reads no byte more than the service accepts.
    assert.match(block, /client_max_body_size 4m;/u);
    // Every other Highlight route keeps the small cap: nothing else may take a large body.
    const caps = [...code.matchAll(/client_max_body_size\s+(\S+);/gu)].map((match) => match[1]);
    assert.equal(caps.filter((cap) => cap === '4m').length, 1);
    assert.equal(caps.includes('5m'), false, 'the old 5 MiB cap is gone');
    assert.match(code, /location\s+\/api\/v1\/highlights\/\s*\{[^}]*client_max_body_size 256k;/u);
  }
});
