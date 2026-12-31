import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../block-ip.mjs', import.meta.url));

/** Runs the command against a throwaway local server that records what it was sent. */
async function run(args, reply = { status: 200, body: {} }) {
  const seen = [];
  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    seen.push({ method: request.method, url: request.url, text });
    response.writeHead(reply.status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(reply.body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const env = {
    ...process.env,
    OWN_PASS_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    OWN_PASS_ADMIN_TOKEN: 'test.access.value',
  };
  const child = spawn(process.execPath, [script, ...args], { env });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const status = await new Promise((resolve) => child.on('close', resolve));
  server.close();
  return { status, output, seen };
}

test('block sends nothing without --yes', async () => {
  const { status, seen, output } = await run(['block', '11.22.33.44', 'scanning']);
  assert.equal(status, 0);
  assert.equal(seen.length, 0);
  assert.match(output, /add --yes/);
});

test('block --yes sends one address and its reason to the admin route', async () => {
  const body = { address: '11.22.33.44', expiresAt: 'tomorrow', id: 'b1' };
  const { status, seen, output } = await run(['block', '11.22.33.44', 'scanning', '--yes'], {
    status: 200,
    body,
  });
  assert.equal(status, 0);
  assert.equal(seen[0].url, '/api/v1/admin/watchdog/response/blocks');
  assert.deepEqual(JSON.parse(seen[0].text), { address: '11.22.33.44', reason: 'scanning' });
  assert.ok(!output.includes('test.access.value'));
});

test('a refusal is named and fails the command', async () => {
  const reply = {
    status: 409,
    body: { errorCode: 'BLOCK_REFUSED', message: 'Not blocked: recent-admin' },
  };
  const { status, output } = await run(['block', '11.22.33.44', 'scanning', '--yes'], reply);
  assert.equal(status, 1);
  assert.match(output, /refused 409 BLOCK_REFUSED recent-admin/);
});

test('a range or a name is refused before anything is sent', async () => {
  for (const target of ['11.22.33.0/24', 'example.com']) {
    const { status, seen } = await run(['block', target, 'scanning', '--yes']);
    assert.equal(status, 1);
    assert.equal(seen.length, 0);
  }
});
