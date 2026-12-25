import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { buildBody, run } from '../../scripts/ops/enter-platform-oauth-apps.mjs';

// The admin API is a fake HTTP server on a loopback port: sign-in, list, put. The tests send marker values and
// then prove none of them is ever printed.
const SCRIPT = path.resolve(
  import.meta.dirname,
  '..',
  '..',
  'scripts',
  'ops',
  'enter-platform-oauth-apps.mjs',
);
const EMAIL = 'ops-admin@example.test';
const PASSWORD = 'marker-password-0001';
const TOKEN = 'marker-access-token-0002';
const GOOGLE_ID = 'marker-google-id-0003';
const GOOGLE_SECRET = 'marker-google-secret-0004';
const SLACK_ID = 'marker-slack-id-0005';
const SLACK_SECRET = 'marker-slack-secret-0006';
const SLACK_AUTHORIZE = 'https://slack.com/oauth/v2_user/authorize';
const SLACK_TOKEN = 'https://slack.com/api/oauth.v2.user.access';
const MARKERS = [PASSWORD, TOKEN, GOOGLE_ID, GOOGLE_SECRET, SLACK_ID, SLACK_SECRET];

async function startFake({
  saved = [],
  loginStatus = 200,
  failPutFor = null,
  listStatus = 200,
} = {}) {
  const calls = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const body = raw === '' ? null : JSON.parse(raw);
      calls.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization ?? null,
        body,
      });
      const send = (status, json) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(json));
      };
      if (req.method === 'POST' && req.url === '/api/v1/auth/login') {
        if (loginStatus !== 200 || body.password !== PASSWORD)
          return send(401, { message: `bad ${body.password}` });
        return send(200, { tokens: { accessToken: TOKEN }, user: {} });
      }
      if (req.headers.authorization !== `Bearer ${TOKEN}`) return send(401, {});
      if (req.method === 'GET' && req.url === '/api/v1/plugins/admin/oauth-apps')
        return send(listStatus, saved);
      const put = /^\/api\/v1\/plugins\/admin\/oauth-apps\/([a-z0-9-]+)$/u.exec(req.url);
      if (req.method === 'PUT' && put !== null) {
        if (put[1] === failPutFor) return send(422, { message: `refused ${body.clientId}` });
        return send(200, { name: put[1] });
      }
      return send(404, {});
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    calls,
    base: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function appsFile(apps) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-ops-test-'));
  const file = path.join(dir, 'apps.json');
  fs.writeFileSync(file, JSON.stringify({ apps }));
  return { file, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function capture() {
  const lines = [];
  return {
    lines,
    io: { out: (l) => lines.push(l), err: (l) => lines.push(l) },
    text: () => lines.join('\n'),
  };
}

const ENV = { CLAW_ADMIN_EMAIL: EMAIL, CLAW_ADMIN_PASSWORD: PASSWORD };
const BOTH = {
  google: { clientId: GOOGLE_ID, clientSecret: GOOGLE_SECRET },
  slack: { clientId: SLACK_ID, clientSecret: SLACK_SECRET },
};

test('a dry run reads but never writes, and says what it would do', async () => {
  const fake = await startFake();
  const f = appsFile(BOTH);
  const out = capture();
  try {
    const code = await run(['--file', f.file, '--base', fake.base], ENV, out.io);
    assert.equal(code, 0);
    assert.deepEqual(
      fake.calls.map((c) => c.method),
      ['POST', 'GET'],
    );
    assert.match(out.text(), /google: would create/u);
    assert.match(out.text(), /slack: would create/u);
    assert.match(out.text(), /DRY RUN/u);
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('--apply writes each app with its vendor defaults, and prints no value', async () => {
  const fake = await startFake();
  const f = appsFile(BOTH);
  const out = capture();
  try {
    const code = await run(['--file', f.file, '--base', fake.base, '--apply'], ENV, out.io);
    assert.equal(code, 0);
    const puts = fake.calls.filter((c) => c.method === 'PUT');
    assert.equal(puts.length, 2);
    const google = puts.find((c) => c.url.endsWith('/google'));
    assert.equal(google.auth, `Bearer ${TOKEN}`);
    assert.equal(google.body.clientId, GOOGLE_ID);
    assert.equal(google.body.clientSecret, GOOGLE_SECRET);
    assert.deepEqual(google.body.extraAuthorizeParams, {
      access_type: 'offline',
      prompt: 'consent',
    });
    assert.ok(google.body.slugs.includes('google-drive') && google.body.slugs.includes('gmail'));
    assert.match(out.text(), /google: created/u);
    for (const marker of MARKERS) assert.ok(!out.text().includes(marker), 'a value was printed');
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('an app that is already saved with no secret in the file keeps its secret (none is sent)', async () => {
  const saved = [
    {
      name: 'slack',
      clientId: SLACK_ID,
      hasSecret: true,
      slugs: ['slack'],
      tokenAuthMethod: 'CLIENT_SECRET_POST',
      extraAuthorizeParams: {},
      authorizeUrl: SLACK_AUTHORIZE,
      tokenUrl: SLACK_TOKEN,
    },
  ];
  const fake = await startFake({ saved });
  const f = appsFile({ slack: { clientId: 'marker-slack-id-new-0007' } });
  const out = capture();
  try {
    const code = await run(['--file', f.file, '--base', fake.base, '--apply'], ENV, out.io);
    assert.equal(code, 0);
    const put = fake.calls.find((c) => c.method === 'PUT');
    assert.equal(put.body.clientSecret, undefined);
    assert.match(out.text(), /slack: updated \(client id\)/u);
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('an identical saved app without a new secret is left alone', async () => {
  const saved = [
    {
      name: 'slack',
      clientId: SLACK_ID,
      hasSecret: true,
      slugs: ['slack'],
      tokenAuthMethod: 'CLIENT_SECRET_POST',
      extraAuthorizeParams: {},
      authorizeUrl: SLACK_AUTHORIZE,
      tokenUrl: SLACK_TOKEN,
    },
  ];
  const fake = await startFake({ saved });
  const f = appsFile({ slack: { clientId: SLACK_ID } });
  const out = capture();
  try {
    assert.equal(await run(['--file', f.file, '--base', fake.base, '--apply'], ENV, out.io), 0);
    assert.equal(fake.calls.filter((c) => c.method === 'PUT').length, 0);
    assert.match(out.text(), /slack: unchanged/u);
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('a vendor that needs a secret is not written without one', async () => {
  const fake = await startFake();
  const f = appsFile({ google: { clientId: GOOGLE_ID } });
  const out = capture();
  try {
    const code = await run(['--file', f.file, '--base', fake.base, '--apply'], ENV, out.io);
    assert.equal(code, 1);
    assert.equal(fake.calls.filter((c) => c.method === 'PUT').length, 0);
    assert.match(out.text(), /google: SKIPPED/u);
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('a failed sign-in stops everything and echoes nothing', async () => {
  const fake = await startFake();
  const f = appsFile(BOTH);
  const out = capture();
  try {
    const code = await run(
      ['--file', f.file, '--base', fake.base, '--apply'],
      { ...ENV, CLAW_ADMIN_PASSWORD: 'marker-wrong-0008' },
      out.io,
    );
    assert.equal(code, 1);
    assert.deepEqual(
      fake.calls.map((c) => c.method),
      ['POST'],
    );
    assert.match(out.text(), /sign-in failed \(HTTP 401\)/u);
    assert.ok(!out.text().includes('marker-wrong-0008'));
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('one refused app does not stop the next, the exit code is 1, and the refusal body is not printed', async () => {
  const fake = await startFake({ failPutFor: 'google' });
  const f = appsFile(BOTH);
  const out = capture();
  try {
    const code = await run(['--file', f.file, '--base', fake.base, '--apply'], ENV, out.io);
    assert.equal(code, 1);
    assert.match(out.text(), /google: FAILED \(HTTP 422\)/u);
    assert.match(out.text(), /slack: created/u);
    for (const marker of MARKERS) assert.ok(!out.text().includes(marker));
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('--only limits the apps; an app named that is not in the file is refused before any call', async () => {
  const fake = await startFake();
  const f = appsFile(BOTH);
  const out = capture();
  try {
    assert.equal(
      await run(['--file', f.file, '--base', fake.base, '--only', 'slack', '--apply'], ENV, out.io),
      0,
    );
    assert.deepEqual(
      fake.calls.filter((c) => c.method === 'PUT').map((c) => c.url.split('/').pop()),
      ['slack'],
    );
    const before = fake.calls.length;
    assert.equal(
      await run(['--file', f.file, '--base', fake.base, '--only', 'nope'], ENV, capture().io),
      2,
    );
    assert.equal(fake.calls.length, before);
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('it refuses plain http to a real host, a missing base, missing credentials and an unknown app without slugs', async () => {
  const f = appsFile(BOTH);
  const unknown = appsFile({ mystery: { clientId: 'x1' } });
  try {
    assert.equal(
      await run(['--file', f.file, '--base', 'http://claw-ai.co'], ENV, capture().io),
      2,
    );
    assert.equal(await run(['--file', f.file], ENV, capture().io), 2);
    assert.equal(
      await run(['--file', f.file, '--base', 'http://127.0.0.1:1'], {}, capture().io),
      2,
    );
    const out = capture();
    assert.equal(
      await run(['--file', unknown.file, '--base', 'http://127.0.0.1:1'], ENV, out.io),
      2,
    );
    assert.match(out.text(), /slugs/u);
  } finally {
    f.cleanup();
    unknown.cleanup();
  }
});

test('a dotenv file works for the known apps, and unknown lines are only counted', async () => {
  const fake = await startFake();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'claw-ops-test-'));
  const file = path.join(dir, 'apps.env');
  fs.writeFileSync(
    file,
    `GOOGLE_CLIENT_ID=${GOOGLE_ID}\nGOOGLE_CLIENT_SECRET=${GOOGLE_SECRET}\nwhat is this line\n`,
  );
  const out = capture();
  try {
    assert.equal(await run(['--file', file, '--base', fake.base, '--apply'], ENV, out.io), 0);
    assert.match(out.text(), /1 line\(s\) of the file were not understood/u);
    assert.ok(!out.text().includes('what is this line'));
    assert.equal(fake.calls.find((c) => c.method === 'PUT').body.clientSecret, GOOGLE_SECRET);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    await fake.close();
  }
});

test('slack saved without its sign-in addresses gets them, even with no new secret', async () => {
  const saved = [
    {
      name: 'slack',
      clientId: SLACK_ID,
      hasSecret: true,
      slugs: ['slack'],
      tokenAuthMethod: 'CLIENT_SECRET_POST',
      extraAuthorizeParams: {},
      authorizeUrl: null,
      tokenUrl: null,
    },
  ];
  const fake = await startFake({ saved });
  const f = appsFile({ slack: { clientId: SLACK_ID } });
  const out = capture();
  try {
    assert.equal(await run(['--file', f.file, '--base', fake.base, '--apply'], ENV, out.io), 0);
    const put = fake.calls.find((c) => c.method === 'PUT');
    assert.equal(put.body.authorizeUrl, SLACK_AUTHORIZE);
    assert.equal(put.body.tokenUrl, SLACK_TOKEN);
    assert.equal(put.body.clientSecret, undefined);
    assert.match(out.text(), /slack: updated \(sign-in addresses\)/u);
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('addresses an administrator saved are kept when the file names none', async () => {
  const addresses = {
    authorizeUrl: 'https://id.example.test/authorize',
    tokenUrl: 'https://id.example.test/token',
    revocationUrl: 'https://id.example.test/revoke',
  };
  const saved = [
    {
      name: 'google',
      clientId: GOOGLE_ID,
      hasSecret: true,
      slugs: ['google-drive'],
      tokenAuthMethod: 'CLIENT_SECRET_POST',
      extraAuthorizeParams: {},
      ...addresses,
    },
  ];
  const fake = await startFake({ saved });
  const f = appsFile({ google: { clientId: GOOGLE_ID } });
  try {
    assert.equal(
      await run(['--file', f.file, '--base', fake.base, '--apply'], ENV, capture().io),
      0,
    );
    const { body } = fake.calls.find((c) => c.method === 'PUT');
    assert.deepEqual(
      {
        authorizeUrl: body.authorizeUrl,
        tokenUrl: body.tokenUrl,
        revocationUrl: body.revocationUrl,
      },
      addresses,
    );
  } finally {
    f.cleanup();
    await fake.close();
  }
});

test('buildBody refuses a bad name or method without quoting the value', () => {
  assert.throws(() => buildBody('Bad Name', { clientId: 'a' }), /not a valid app name/u);
  assert.throws(
    () => buildBody('slack', { clientId: 'a', tokenAuthMethod: 'MARKER_METHOD' }),
    (e) => !e.message.includes('MARKER_METHOD'),
  );
});

test('as a real process: exit code 0 on a dry run, nothing sensitive on stdout or stderr', async () => {
  const fake = await startFake();
  const f = appsFile(BOTH);
  try {
    const child = await new Promise((resolve) => {
      const p = spawn(process.execPath, [SCRIPT, '--file', f.file, '--base', fake.base], {
        env: { ...process.env, ...ENV },
      });
      let text = '';
      p.stdout.on('data', (d) => (text += d));
      p.stderr.on('data', (d) => (text += d));
      p.on('close', (status) => resolve({ status, text }));
    });
    assert.equal(child.status, 0);
    for (const marker of MARKERS) assert.ok(!child.text.includes(marker));
    assert.equal(spawnSync(process.execPath, [SCRIPT, '--bogus']).status, 2);
  } finally {
    f.cleanup();
    await fake.close();
  }
});
