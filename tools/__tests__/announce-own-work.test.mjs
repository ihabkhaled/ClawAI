// The server-side signer (ADR-336): what it hands the watchdog, and that it never fails its caller.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { generateKeyPairSync, verify } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const script = 'scripts/watchdog/announce-own-work.sh';
const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bash = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';

// A program first on PATH stands in for docker (`timeout` runs programs, not shell functions).
const FAKE_DOCKER = `#!/usr/bin/env bash
if [ "$1" = ps ]; then echo abc123; exit 0; fi
cat >"$OUT"
printf '%s\\n' "$ANSWER"
`;
const PREPEND = 'bin="$(cygpath -u "$FAKE" 2>/dev/null || echo "$FAKE")"; PATH="$bin:$PATH"';

function run({ args, key = true, answer = 'accepted' }) {
  const dir = mkdtempSync(join(tmpdir(), 'announce-'));
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const keyFile = join(dir, 'deploy.key').replaceAll('\\', '/');
  if (key) writeFileSync(keyFile, privateKey.export({ format: 'pem', type: 'pkcs8' }));
  const out = join(dir, 'sent').replaceAll('\\', '/');
  writeFileSync(join(dir, 'docker'), FAKE_DOCKER, { mode: 0o755 });
  const result = spawnSync(bash, ['-c', `${PREPEND}; bash ${script} ${args}`], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CLAW_OWN_PASS_KEY: keyFile, FAKE: dir, OUT: out, ANSWER: answer },
  });
  const sent = existsSync(out) ? readFileSync(out, 'utf8').trim() : null;
  rmSync(dir, { recursive: true, force: true });
  return { ...result, sent, publicKey };
}

test('sends a signed, short-lived deploy pass and prints neither key nor pass', () => {
  const { status, sent, publicKey, stdout, stderr } = run({ args: 'container,database 60' });
  assert.equal(status, 0);
  const [body, signature] = sent.split('.');
  assert.ok(verify(null, Buffer.from(body), publicKey, Buffer.from(signature, 'base64url')));
  const pass = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  assert.deepEqual([pass.v, pass.actor, pass.scopes], [1, 'deploy', ['container', 'database']]);
  assert.equal(pass.expiresAt - pass.issuedAt, 60 * 60_000);
  assert.match(pass.nonce, /^[\w-]{24,}$/);
  const printed = `${stdout}${stderr}`;
  assert.match(printed, /accepted/);
  assert.ok(!printed.includes(body) && !printed.includes('PRIVATE KEY'));
});

test('does nothing, and succeeds, when this machine has no key', () => {
  const { status, sent, stderr } = run({ args: 'database 60', key: false });
  assert.equal(status, 0);
  assert.equal(sent, null);
  assert.match(stderr, /no readable key/);
});

test('succeeds when the watchdog refuses, and says why', () => {
  const { status, stderr } = run({ args: 'database 60', answer: 'refused replayed' });
  assert.equal(status, 0);
  assert.match(stderr, /not accepted \(refused replayed\)/);
});

for (const args of ['web 60', 'database 121', 'database 0', "'database\";x' 5"]) {
  test(`signs nothing for ${args}`, () => {
    const { status, sent } = run({ args });
    assert.equal(status, 0);
    assert.equal(sent, null);
  });
}
