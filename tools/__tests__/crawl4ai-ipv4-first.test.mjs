import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// crawl4ai pins the FIRST address a name resolves to and dials it through scraper-egress. On a network with
// no route glibc puts IPv6 first, and nothing there reaches IPv6, so every dual-stack site failed (2026-12-25).
// infra/crawl4ai/gai.conf puts IPv4 first; this keeps it mounted and complete.

const FILES = ['docker/docker-compose.dev.services.yml', 'docker/docker-compose.prod.services.yml'];
const MOUNT = '../infra/crawl4ai/gai.conf:/etc/gai.conf:ro';

for (const file of FILES) {
  test(`${file}: crawl4ai gets the IPv4-first resolver order, read-only`, () => {
    const compose = parse(readFileSync(repoPath(file), 'utf8'), { merge: true });
    assert.ok(compose.services.crawl4ai.volumes.includes(MOUNT), 'gai.conf is not mounted');
  });
}

test('gai.conf ranks IPv4 above every other address and keeps the rest of the glibc table', () => {
  const table = new Map(
    readFileSync(repoPath('infra/crawl4ai/gai.conf'), 'utf8')
      .split(/\r?\n/u)
      .filter((line) => line.startsWith('precedence '))
      .map((line) => line.split(/\s+/u))
      .map(([, prefix, value]) => [prefix, Number(value)]),
  );
  // One precedence line replaces the whole built-in table, so a missing row changes the order silently.
  assert.deepEqual(
    [...table.keys()].sort(),
    ['2002::/16', '::/0', '::/96', '::1/128', '::ffff:0:0/96'].sort(),
  );
  const ipv4 = table.get('::ffff:0:0/96');
  for (const [prefix, value] of table) {
    if (prefix !== '::ffff:0:0/96') assert.ok(ipv4 > value, `${prefix} outranks IPv4`);
  }
});
