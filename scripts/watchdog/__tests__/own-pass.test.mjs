import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { verify } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../own-pass.mjs', import.meta.url));

test('a signed pass verifies with the printed public key, and bad requests are refused', () => {
  const home = mkdtempSync(join(tmpdir(), 'own-pass-'));
  const run = (...args) =>
    spawnSync(process.execPath, [script, ...args], {
      encoding: 'utf8',
      env: { ...process.env, HOME: home, USERPROFILE: home },
    });
  try {
    const publicKey = run('keygen', 'claude').stdout;
    assert.match(publicKey, /BEGIN PUBLIC KEY/);
    assert.equal(run('keygen', 'claude').status, 1, 'a key is never overwritten');

    const [body, signature] = run('sign', 'claude', 'database,server', '5')
      .stdout.trim()
      .split('.');
    assert.ok(verify(null, Buffer.from(body), publicKey, Buffer.from(signature, 'base64url')));
    const pass = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    assert.deepEqual(pass.scopes, ['database', 'server']);
    assert.equal(pass.expiresAt - pass.issuedAt, 300_000);

    assert.equal(run('sign', 'claude', 'everything', '5').status, 1);
    assert.equal(run('sign', 'claude', 'database', '121').status, 1);
    assert.equal(run('sign', 'stranger', 'database', '5').status, 1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

const BEARER = 'fake.admin.token';
const PASS = 'fake-body.fake-signature';

// Async on purpose: spawnSync would block the fake server running in this process.
function submit(args, env, input = '') {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script, 'submit', ...args], {
      env: { ...process.env, OWN_PASS_ADMIN_TOKEN: BEARER, ...env },
    });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (status) => resolve({ status, output }));
    child.stdin.end(input);
  });
}

async function withFakeServer(status, answer, run) {
  const seen = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      seen.push({ method: request.method, url: request.url, headers: request.headers, body });
      response.writeHead(status, { 'content-type': 'application/json', location: '/elsewhere' });
      response.end(JSON.stringify(answer));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ OWN_PASS_BASE_URL: base }, seen);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('submit posts the pass, given as an argument or on stdin', async () => {
  await withFakeServer(200, { actor: 'claude' }, async (env, seen) => {
    for (const result of [await submit([PASS], env), await submit(['-'], env, `${PASS}\n`)]) {
      assert.deepEqual(result, { status: 0, output: 'accepted\n' });
    }
    assert.equal(seen.length, 2);
    for (const request of seen) {
      assert.equal(request.method, 'POST');
      assert.equal(request.url, '/api/v1/admin/watchdog/own-pass');
      assert.equal(request.headers.authorization, `Bearer ${BEARER}`);
      assert.deepEqual(JSON.parse(request.body), { token: PASS });
    }
  });
});

test('submit reports a refusal without printing secrets or echoed text', async () => {
  const rejected = { errorCode: 'OWN_PASS_REJECTED', message: 'Own-pass rejected: expired' };
  await withFakeServer(400, rejected, async (env) => {
    const result = await submit([PASS], env);
    assert.deepEqual(result, { status: 1, output: 'refused 400 OWN_PASS_REJECTED expired\n' });
  });
  const echo = { errorCode: BEARER, message: `${BEARER} ${PASS}` };
  await withFakeServer(401, echo, async (env) => {
    assert.deepEqual(await submit([PASS], env), { status: 1, output: 'refused 401\n' });
  });
});

test('submit does not follow a redirect', async () => {
  await withFakeServer(307, {}, async (env, seen) => {
    assert.equal((await submit([PASS], env)).status, 1);
    assert.equal(seen.length, 1);
  });
});

test('submit refuses bad settings and an empty pass before sending anything', async () => {
  const local = { OWN_PASS_BASE_URL: 'http://127.0.0.1:1' };
  const cases = [
    [[PASS], { OWN_PASS_BASE_URL: '' }],
    [[PASS], { OWN_PASS_BASE_URL: 'http://watchdog.invalid' }],
    [[PASS], { OWN_PASS_BASE_URL: 'http://localhost.invalid' }],
    [[PASS], { ...local, OWN_PASS_ADMIN_TOKEN: '' }],
    [['-'], local],
    [[PASS], local], // nothing listens: unreachable
  ];
  for (const [args, env] of cases) {
    const result = await submit(args, env);
    assert.equal(result.status, 1);
    assert.doesNotMatch(result.output, /invalid|127\.0\.0\.1|fake/);
  }
});

test('send signs and submits in one step and prints no pass', async () => {
  const home = mkdtempSync(join(tmpdir(), 'own-pass-send-'));
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  assert.equal(spawnSync(process.execPath, [script, 'keygen', 'claude'], { env }).status, 0);
  let sent = '';
  const server = createServer(async (request, response) => {
    for await (const chunk of request) sent += chunk;
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const child = spawn(process.execPath, [script, 'send', 'claude', 'server', '30'], {
    env: {
      ...env,
      OWN_PASS_BASE_URL: `http://127.0.0.1:${server.address().port}`,
      OWN_PASS_ADMIN_TOKEN: 'test.access.value',
    },
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const status = await new Promise((resolve) => child.on('close', resolve));
  server.close();
  rmSync(home, { recursive: true, force: true });
  assert.equal(status, 0);
  const { token } = JSON.parse(sent);
  assert.equal(output, 'accepted\n');
  assert.equal(token.split('.').length, 2);
});
