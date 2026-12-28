import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { verify } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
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
