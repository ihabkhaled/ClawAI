import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { after, before, test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';
import {
  exitCodeFor,
  main,
  ReplayRefusal,
  readShapes,
  resolveLocalTarget,
  sendShape,
  toShape,
} from '../security/attack-replay.mjs';

// ADR-284: the replay sends attack requests, so it must never reach anything but this machine.

const answers =
  (...addresses) =>
  async () =>
    addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

test('refuses every target that is not this machine', async () => {
  for (const target of [
    'http://192.0.2.10',
    'http://10.0.0.5',
    'http://192.168.1.1',
    'http://172.17.0.1',
    'http://169.254.169.254',
    'http://0.0.0.0',
    'http://[2001:db8::1]',
    'http://[::ffff:192.0.2.10]',
    'ftp://127.0.0.1',
    'http://user:pass@127.0.0.1',
    'not a url',
  ]) {
    await assert.rejects(resolveLocalTarget(target), ReplayRefusal, target);
  }
});

test('refuses a name unless every address it resolves to is this machine', async () => {
  for (const lookup of [answers('192.0.2.10'), answers('127.0.0.1', '192.0.2.10'), answers()]) {
    await assert.rejects(resolveLocalTarget('https://example.com', lookup), ReplayRefusal);
  }
  const target = await resolveLocalTarget('https://claw.local', answers('::1', '127.0.0.1'));
  assert.deepEqual(
    [target.address, target.port, target.hostHeader],
    ['127.0.0.1', 443, 'claw.local'],
  );
});

test('accepts loopback addresses', async () => {
  for (const url of ['http://127.0.0.1:4000', 'http://127.9.9.9', 'http://[::1]:8080']) {
    assert.ok(await resolveLocalTarget(url), url);
  }
});

test('skips a shape that is not a plain request to a path', () => {
  assert.equal(toShape({ method: 'DELETE', path: '/x' }), null);
  assert.equal(toShape({ method: 'GET', path: 'http://example.com/x' }), null);
  assert.equal(toShape({ method: 'GET', path: '/a b' }), null);
  assert.equal(toShape({ method: 'GET', path: '/a\r\nHost: example.com' }), null);
  assert.equal(toShape({ summary: 'not a request' }), null);
  assert.equal(
    toShape({ path: '/x', userAgent: 'a\r\nX-Injected: 1' }).userAgent,
    'aX-Injected: 1',
  );
});

test('reads an exported events file', () => {
  const { shapes, skipped } = readShapes({
    dataset: 'events',
    items: [
      { kind: 'attack-signature', evidence: { evidence: { method: 'get', path: '/a?q=1' } } },
      { kind: 'attack-signature', evidence: { method: 'GET', path: '/b' } },
      { kind: 'deployment', evidence: {} },
    ],
  });
  assert.deepEqual(
    shapes.map((shape) => `${shape.method} ${shape.path}`),
    ['GET /a?q=1', 'GET /b'],
  );
  assert.equal(skipped, 1);
});

test('every committed sample shape can be sent', () => {
  const document = JSON.parse(
    fs.readFileSync(repoPath('infra/security-samples/attack-shapes.json'), 'utf8'),
  );
  assert.equal(readShapes(document).skipped, 0);
});

let server;
let base;
const seen = [];

before(async () => {
  server = http.createServer((request, response) => {
    seen.push({ url: request.url, host: request.headers.host });
    if (request.url === '/closed') return void request.socket.destroy();
    if (request.url === '/open') return void response.writeHead(200).end('secret');
    if (request.url === '/broken') return void response.writeHead(500).end();
    if (request.url === '/upgrade') {
      return void response.writeHead(301, { location: 'https://localhost/upgrade' }).end();
    }
    return void response.writeHead(403).end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('judges what a local server answers and never follows a redirect', async () => {
  const target = await resolveLocalTarget(base);
  const verdict = async (path) => (await sendShape(target, toShape({ path }))).verdict;
  assert.equal(await verdict('/forbidden'), 'refused');
  assert.equal(await verdict('/closed'), 'refused');
  assert.equal(await verdict('/open'), 'got-through');
  assert.equal(await verdict('/broken'), 'got-through');
  assert.equal(await verdict('/upgrade'), 'inconclusive');
  assert.equal(seen.filter((request) => request.url === '/upgrade').length, 1);
});

test('a server that is not running is never reported as refusing', async () => {
  const target = await resolveLocalTarget('http://127.0.0.1:1');
  assert.equal((await sendShape(target, toShape({ path: '/x' }))).verdict, 'inconclusive');
});

test('the exit code is 0 only when everything was refused', () => {
  const refused = { verdict: 'refused' };
  assert.equal(exitCodeFor([refused, refused]), 0);
  assert.equal(exitCodeFor([refused, { verdict: 'got-through' }]), 1);
  assert.equal(exitCodeFor([refused, { verdict: 'inconclusive' }]), 2);
  assert.equal(exitCodeFor([]), 2);
});

test('the command sends nothing to a target that is not local', async () => {
  const lines = [];
  assert.equal(await main(['--target=http://192.0.2.10'], (line) => lines.push(line)), 2);
  assert.match(lines.join('\n'), /^Refused: .*local stack only/);
  assert.equal(lines.length, 1);
});
