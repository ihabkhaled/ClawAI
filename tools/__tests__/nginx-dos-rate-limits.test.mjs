import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

// Local pentest 2026-12-05 (docs/11-runbooks/pentest-findings-2026-12-05-local-dos-resilience.md §1):
// chat-messages, in-thread search and the AI-backed deep-research job queue had no endpoint-specific
// rate-limit zone, and at up to 200 req/s sustained for 20s not one request was throttled. These
// tests pin the fix: a dedicated zone per route, keyed UNCONDITIONALLY on $binary_remote_addr (never
// exempted for a source address nginx classifies as private, unlike claw_general/claw_static).

const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const NGINX_CONF = read('infra/nginx/nginx.conf');
const TEMPLATE = read('infra/nginx/nginx.distributed.conf.template');
const LOCATIONS = read('infra/nginx/locations.conf');

/** Every `{ ... }` block with its head and its OWN lines (nested blocks excluded). */
function blocks(text) {
  const result = [];
  const stack = [];
  for (const line of text.split('\n')) {
    const code = line.replace(/#.*$/u, '');
    if (/\{\s*$/u.test(code)) stack.push({ head: code.trim().replace(/\s*\{$/u, ''), lines: [] });
    else if (/^\s*\}/u.test(code)) result.push(stack.pop());
    else if (stack.length > 0) stack.at(-1).lines.push(code);
  }
  return result.filter(Boolean);
}

const NEW_ZONES = [
  { name: 'chat_send', rate: '90r/m' },
  { name: 'chat_thread_search', rate: '180r/m' },
  { name: 'research_deep_jobs', rate: '10r/m' },
];

test('each new zone is declared, keyed unconditionally on $binary_remote_addr, in both edge configs', () => {
  for (const [name, text] of [
    ['nginx.conf', NGINX_CONF],
    ['the distributed template', TEMPLATE],
  ]) {
    for (const zone of NEW_ZONES) {
      assert.match(
        text,
        new RegExp(
          String.raw`limit_req_zone \$binary_remote_addr zone=${zone.name}:10m rate=${zone.rate};`,
          'u',
        ),
        `${name}: zone ${zone.name} missing or not keyed on $binary_remote_addr`,
      );
    }
  }
});

test('the new zones never share a key with the private-address-exempting claw_general map', () => {
  // claw_general's key comes from $claw_general_key / $claw_addr_key, which is blanked for a
  // private source address (nginx.conf:150-154). Each new zone's limit_req_zone line must use the
  // raw $binary_remote_addr variable directly, not one of those derived keys.
  for (const text of [NGINX_CONF, TEMPLATE]) {
    for (const zone of NEW_ZONES) {
      const line = text
        .split('\n')
        .find((candidate) => candidate.includes(`zone=${zone.name}:10m`));
      assert.ok(line, `zone ${zone.name} line not found`);
      assert.match(line, /limit_req_zone\s+\$binary_remote_addr\s+zone=/u);
    }
  }
});

test('the rate numbers agree between nginx.conf and the distributed template', () => {
  for (const zone of NEW_ZONES) {
    const inConf = NGINX_CONF.match(
      new RegExp(String.raw`zone=${zone.name}:10m rate=(\S+);`, 'u'),
    )?.[1];
    const inTemplate = TEMPLATE.match(
      new RegExp(String.raw`zone=${zone.name}:10m rate=(\S+);`, 'u'),
    )?.[1];
    assert.ok(inConf, `${zone.name} missing from nginx.conf`);
    assert.equal(inConf, inTemplate, `${zone.name} rate drifted between the two files`);
  }
});

const EXPECTED_LOCATIONS = [
  { head: 'location = /api/v1/chat-messages', zone: 'chat_send', burst: '20' },
  {
    head: 'location ~ ^/api/v1/chat-messages/thread/[^/]+/search$',
    zone: 'chat_thread_search',
    burst: '40',
  },
  { head: 'location = /api/v1/research/deep/jobs', zone: 'research_deep_jobs', burst: '3' },
];

test('each dedicated route has its own zone and still repeats claw_general and claw_crawler', () => {
  for (const [name, text] of [
    ['locations.conf', LOCATIONS],
    ['the distributed template', TEMPLATE],
  ]) {
    for (const expected of EXPECTED_LOCATIONS) {
      const block = blocks(text).find((candidate) => candidate.head === expected.head);
      assert.ok(block, `${name}: location "${expected.head}" is missing`);
      const body = block.lines.join('\n');
      assert.match(
        body,
        new RegExp(String.raw`limit_req\s+zone=${expected.zone}\s+burst=${expected.burst}\s+nodelay;`, 'u'),
        `${name}: "${expected.head}" lacks its own ${expected.zone} zone`,
      );
      assert.match(
        body,
        /limit_req\s+zone=claw_general\s+burst=400\s+nodelay;/u,
        `${name}: "${expected.head}" lacks claw_general`,
      );
      assert.match(
        body,
        /limit_req\s+zone=claw_crawler\s+burst=150\s+nodelay;/u,
        `${name}: "${expected.head}" lacks claw_crawler`,
      );
    }
  }
});

test('the exact chat-send location wins over the generic chat-messages prefix', () => {
  for (const text of [LOCATIONS, TEMPLATE]) {
    const exactIndex = text.indexOf('location = /api/v1/chat-messages {');
    const prefixIndex = text.indexOf('location /api/v1/chat-messages {');
    assert.ok(exactIndex >= 0, 'exact chat-messages location missing');
    assert.ok(prefixIndex >= 0, 'generic chat-messages prefix location missing');
  }
});

test('the exact research/deep/jobs location coexists with the generic research prefix', () => {
  for (const text of [LOCATIONS, TEMPLATE]) {
    assert.ok(text.includes('location = /api/v1/research/deep/jobs {'));
    assert.ok(text.includes('location /api/v1/research {'));
  }
});
