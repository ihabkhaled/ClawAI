import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// Firecrawl is five containers on the host that serves users. A restart of it starved that host for half an hour
// (production, 2026-12-18), so its limits are pinned: every container is capped, none may swap, and the browser
// service, which never relaunches a dead Chromium by itself, is stopped by its healthcheck so `restart` heals it.
// The API is one process: a page that froze it blocked every other read until it finished (2026-12-22).

const FILES = ['docker/docker-compose.dev.services.yml', 'docker/docker-compose.prod.services.yml'];
const NAMES = ['api', 'playwright', 'redis', 'rabbitmq', 'postgres'].map((n) => `firecrawl-${n}`);
const MIB_PER_UNIT = { m: 1, g: 1024 };
const TOTAL_CAP_MIB = 5 * 1024;

const mib = (limit) => Number.parseInt(limit, 10) * MIB_PER_UNIT[limit.at(-1)];

for (const file of FILES) {
  const { services } = parse(readFileSync(repoPath(file), 'utf8'), { merge: true });

  test(`${file}: every Firecrawl container is capped, without swap, under 5 GB together`, () => {
    for (const name of NAMES) {
      assert.ok(services[name].mem_limit, `${name} has no memory limit`);
      assert.equal(services[name].memswap_limit, services[name].mem_limit, `${name} may swap`);
    }
    const total = NAMES.reduce((sum, name) => sum + mib(services[name].mem_limit), 0);
    assert.ok(total <= TOTAL_CAP_MIB, `the caps add up to ${String(total)} MiB`);
  });

  test(`${file}: the two that run page code are capped in CPU and killed before the API`, () => {
    for (const name of ['firecrawl-api', 'firecrawl-playwright']) {
      assert.ok(services[name].cpus > 0 && services[name].cpus <= 2, `${name} has no CPU cap`);
      assert.ok(services[name].oom_score_adj > 0);
    }
    assert.match(services['firecrawl-api'].environment.NODE_OPTIONS, /--max-old-space-size=512$/u);
  });

  test(`${file}: a frozen API is killed after six misses in a row, not on one slow answer`, () => {
    const api = services['firecrawl-api'];
    const [, command] = api.healthcheck.test;
    assert.match(command, /AbortSignal\.timeout\(8000\)/u);
    assert.match(command, /if\(n>=6\)\{[^}]*\}\);process\.kill\(-1,'SIGKILL'\)\}/u);
    assert.equal(api.restart, 'unless-stopped');
  });

  test(`${file}: a dead Chromium stops the browser service, a slow answer does not`, () => {
    const browser = services['firecrawl-playwright'];
    const [kind, command] = browser.healthcheck.test;
    assert.equal(kind, 'CMD-SHELL');
    assert.match(command, /r\.status===503\)process\.kill\(1,'SIGTERM'\)/u);
    assert.match(command, /\.catch\(\(\)=>process\.exit\(1\)\)/u);
    // Without an init as process 1 the stop signal would be ignored.
    assert.equal(browser.init, true);
    assert.equal(browser.restart, 'unless-stopped');
  });
}
