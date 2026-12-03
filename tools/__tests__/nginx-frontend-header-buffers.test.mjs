import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';
import { docker, dockerSkipReason, uniqueName } from './helpers/docker.mjs';

// Production, 2026-12-03: /en/pricing?gclid=<440 characters> answered the 503 maintenance page. nginx logged
// "upstream sent too big header while reading response header from upstream": the frontend's headers are about
// 3.6 KB (CSP 2 KB, preload Link 0.8 KB) and Next.js copies the whole query into `x-middleware-rewrite` (and, on a
// redirect, into `location` AND `Refresh`), past nginx's one-page (4k) default `proxy_buffer_size`. Ad and tracking
// links carry such queries. Every location that proxies to the frontend, in both edge files, needs the bigger buffers.
//
// The static tests always run. The throwaway-container tests (the real location blocks against a stub that sends
// production-sized headers) run with CLAW_DOCKER_TESTS=1.

const EDGE_FILES = ['infra/nginx/locations.conf', 'infra/nginx/nginx.distributed.conf.template'];
const BUFFER_DIRECTIVES = /^\s*proxy_(?:buffer_size|buffers|busy_buffers_size)\s[^;]*;\s*$/gmu;
const MIN_HEADER_BUFFER_BYTES = 16 * 1024;

const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');

/** Every location block (comments stripped) as `{ name, text }`, braces matched. */
function locationBlocks(source) {
  const text = source.replace(/(^|\s)#.*$/gmu, '$1');
  const open = /location\s+(?:(?:=|~\*?|\^~)\s+)?(?:"[^"]+"|\S+)\s*\{/gu;
  const blocks = [];
  for (let match = open.exec(text); match !== null; match = open.exec(text)) {
    let depth = 1;
    let index = open.lastIndex;
    for (; depth > 0 && index < text.length; index += 1) {
      if (text[index] === '{') depth += 1;
      if (text[index] === '}') depth -= 1;
    }
    blocks.push({
      name: match[0].replace(/\s*\{$/u, ''),
      text: text.slice(match.index, index),
    });
  }
  return blocks;
}

const frontendBlocks = (file) =>
  locationBlocks(read(file)).filter((block) =>
    /claw-frontend:3000|\$origin_frontend/u.test(block.text),
  );

const bytes = (value) => {
  const found = /^(\d+)(k?)$/u.exec(value);
  assert.ok(found, `unreadable size ${value}`);
  return Number(found[1]) * (found[2] === 'k' ? 1024 : 1);
};

describe('nginx holds the frontend response headers of a long query', () => {
  for (const file of EDGE_FILES) {
    test(`every frontend location in ${file} sizes its header buffers`, () => {
      const blocks = frontendBlocks(file);
      assert.ok(blocks.length >= 3, `expected the callback, contact and catch-all in ${file}`);
      for (const { name, text } of blocks) {
        const size = /proxy_buffer_size\s+(\S+);/u.exec(text);
        const buffers = /proxy_buffers\s+(\d+)\s+(\S+);/u.exec(text);
        const busy = /proxy_busy_buffers_size\s+(\S+);/u.exec(text);
        assert.ok(size && buffers && busy, `${name}: a header buffer directive is missing`);
        const count = Number(buffers[1]);
        const each = bytes(buffers[2]);
        assert.ok(bytes(size[1]) >= MIN_HEADER_BUFFER_BYTES, `${name}: proxy_buffer_size`);
        // nginx refuses to start unless these two hold.
        assert.ok(bytes(busy[1]) >= Math.max(bytes(size[1]), each), `${name}: busy is too small`);
        assert.ok(bytes(busy[1]) <= (count - 1) * each, `${name}: busy is too large`);
      }
    });
  }
});

const skip = dockerSkipReason();
const IMAGE = process.env.CLAW_NGINX_TEST_IMAGE ?? 'nginx:alpine';
const CONTAINER = uniqueName('header-buffers');

/** Headers the production frontend sent on 2026-12-03, by size: 3.6 KB before any query. */
const STUB_HEADERS = [
  `add_header Content-Security-Policy "${'c'.repeat(2025)}";`,
  `add_header Link "${'l'.repeat(770)}";`,
  `add_header Set-Cookie "claw-locale=${'v'.repeat(95)}";`,
  `add_header X-Filler "${'f'.repeat(600)}";`,
].join('\n      ');

/**
 * One nginx: a stub frontend on :3000 and, for each edge file with and without its buffer directives, a server
 * made of that file's own frontend location blocks.
 */
function harness() {
  const edges = [];
  let port = 8000;
  for (const file of EDGE_FILES) {
    for (const buffered of [true, false]) {
      let blocks = frontendBlocks(file)
        .map((block) => block.text)
        .join('\n')
        .replace(
          /http:\/\/claw-frontend:3000|https:\/\/\$origin_frontend/gu,
          'http://127.0.0.1:3000',
        );
      if (!buffered) blocks = blocks.replace(BUFFER_DIRECTIVES, '');
      edges.push({ file, buffered, port, blocks });
      port += 1;
    }
  }
  const servers = edges.map(
    (edge) => `  server {
    listen ${edge.port};
    ${edge.blocks}
    location @claw_429 { return 429; }
    location @claw_429_oauth { return 429; }
    location = /maintenance.html { internal; return 503; }
  }`,
  );
  const config = `events {}
http {
  log_format claw_oauth '$status';
  map $http_upgrade $connection_upgrade { default upgrade; '' close; }
  large_client_header_buffers 4 16k;
  server {
    listen 3000;
    large_client_header_buffers 4 32k;
    location / {
      ${STUB_HEADERS}
      add_header x-middleware-rewrite "$uri?$args";
      return 200 "frontend-ok";
    }
    location /agent/pair {
      ${STUB_HEADERS}
      add_header Refresh "0;url=/en$uri?$args";
      add_header X-Location "/en$uri?$args";
      return 200 "frontend-ok";
    }
  }
${servers.join('\n')}
}
`;
  return { config, edges };
}

describe('the real frontend locations against production-sized headers', { skip }, () => {
  const { config, edges } = harness();
  let work;

  const status = (port, url) =>
    docker([
      'exec',
      CONTAINER,
      'curl',
      '-s',
      '-o',
      '/dev/null',
      '--max-time',
      '20',
      '-w',
      '%{http_code}',
      `http://127.0.0.1:${port}${url}`,
    ]).stdout;

  const paths = ['/en/pricing', '/api/contact', '/en/highlights/youtube/callback'];

  before(() => {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-header-buffers-'));
    const file = path.join(work, 'nginx.conf');
    fs.writeFileSync(file, config);
    const run = docker([
      'run',
      '-d',
      '--name',
      CONTAINER,
      '-v',
      `${file}:/etc/nginx/nginx.conf:ro`,
      IMAGE,
    ]);
    assert.equal(run.status, 0, run.output);
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (status(edges[0].port, '/en') === '200') return;
      docker(['exec', CONTAINER, 'sleep', '0.5']);
    }
    assert.fail(`the harness never answered: ${docker(['logs', CONTAINER]).output}`);
  });

  after(() => {
    docker(['rm', '-f', CONTAINER]);
    if (work) fs.rmSync(work, { recursive: true, force: true });
  });

  for (const edge of edges.filter((candidate) => candidate.buffered)) {
    test(`${edge.file}: long queries answer 200 on every frontend location`, () => {
      for (const url of paths) {
        for (const length of [440, 2000, 8000]) {
          const code = status(edge.port, `${url}?gclid=${'a'.repeat(length)}`);
          assert.equal(code, '200', `${url} with a ${length}-character query`);
        }
      }
      // A redirect repeats the query in two headers.
      assert.equal(status(edge.port, `/agent/pair?code=${'a'.repeat(5000)}`), '200');
    });
  }

  for (const edge of edges.filter((candidate) => !candidate.buffered)) {
    test(`${edge.file}: without the directives the same request fails (the production bug)`, () => {
      assert.equal(status(edge.port, '/en/pricing'), '200');
      assert.notEqual(status(edge.port, `/en/pricing?gclid=${'a'.repeat(440)}`), '200');
      assert.match(docker(['logs', CONTAINER]).output, /upstream sent too big header/u);
    });
  }
});
