import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

// This Redis has no ACL file, so a user made with ACL SETUSER is gone after every restart and the
// watchdog's Redis watcher stayed blind until somebody re-ran provision.sh. The compose entrypoint now
// declares the user on every start. It must never be able to stop Redis from starting, and must never
// touch the main password.

const read = (relative) => fs.readFileSync(repoPath(relative), 'utf8').replaceAll('\r\n', '\n');
const redisOf = (file) => parse(read(`docker/docker-compose.${file}.databases.yml`)).services.redis;
/** The shell text as the container receives it: compose turns `$$` into `$`. */
const scriptOf = (service) => service.entrypoint[2].replaceAll('$$', '$');

for (const file of ['dev', 'prod']) {
  test(`${file}: Redis declares the monitoring user itself and still starts with requirepass`, () => {
    const redis = redisOf(file);
    assert.deepEqual(redis.entrypoint.slice(0, 2), ['/bin/sh', '-c']);
    assert.equal(redis.command[0], 'redis-server');
    assert.equal(redis.command[1], '--requirepass');
    assert.match(scriptOf(redis), /exec docker-entrypoint\.sh "\$@"/u);
    // A missing monitoring password must never stop Redis, so the variable is optional.
    assert.equal(
      redis.environment.WATCHDOG_DB_MONITOR_PASSWORD,
      '${WATCHDOG_DB_MONITOR_PASSWORD:-}',
    );
    // An ACL file would replace the default user (and its password) and a bad one stops Redis.
    assert.doesNotMatch(JSON.stringify(redis), /aclfile/u);
  });

  test(`${file}: every $ in the entrypoint is escaped, so compose never substitutes a secret into it`, () => {
    assert.ok(!redisOf(file).entrypoint[2].replaceAll('$$', '').includes('$'));
  });
}

test('dev and prod run the same entrypoint', () => {
  assert.equal(scriptOf(redisOf('dev')), scriptOf(redisOf('prod')));
});

test('the user gets exactly the rights provision.sh gives it, and no key pattern', () => {
  const provision = /-@all ([+a-z| ]+)/u.exec(read('infra/watchdog-db-provision/provision.sh'));
  const granted = scriptOf(redisOf('prod'))
    .split('-@all')[1]
    .split('\n')[0]
    .replaceAll("'", '')
    .trim();
  assert.equal(granted, provision[1].trim());
  assert.doesNotMatch(scriptOf(redisOf('prod')), /~|allkeys|\+@/u);
});

const SHELL = ['sh', 'C:\\Program Files\\Git\\bin\\sh.exe'].find(
  (shell) => spawnSync(shell, ['-c', 'command -v sha256sum']).status === 0,
);

/** Runs the real entrypoint text with the final `exec` replaced by a print of what Redis would get. */
function start(password, args = ['redis-server', '--requirepass', 'main-password']) {
  const script = scriptOf(redisOf('prod')).replace(
    'exec docker-entrypoint.sh "$@"',
    'printf \'%s\\n\' "$@"; echo "left=${WATCHDOG_DB_MONITOR_PASSWORD-unset}"',
  );
  const result = spawnSync(SHELL, ['-c', script, 'claw-redis-entrypoint', ...args], {
    encoding: 'utf8',
    env: { ...process.env, WATCHDOG_DB_MONITOR_PASSWORD: password },
  });
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trimEnd().split('\n');
  return { args: lines.slice(0, -1), left: lines.at(-1), stderr: result.stderr };
}

const GOOD = '0123456789abcdef'.repeat(3);

test('a good password adds the user by its hash, never in clear text', { skip: !SHELL }, () => {
  const { args, left } = start(GOOD);
  assert.deepEqual(args, [
    'redis-server',
    '--requirepass',
    'main-password',
    '--user',
    'watchdog_monitor',
    'on',
    `#${createHash('sha256').update(GOOD).digest('hex')}`,
    '-@all',
    '+ping',
    '+info',
    '+client|list',
    '+acl|list',
    '+acl|log',
  ]);
  assert.equal(left, 'left=unset');
});

for (const [name, password] of [
  ['empty', ''],
  ['too short', 'abc123'],
  ['not hex', 'z'.repeat(48)],
  ['full of spaces and quotes', `${'a'.repeat(30)} " --requirepass x`],
]) {
  test(`a ${name} password leaves Redis exactly as before`, { skip: !SHELL }, () => {
    assert.deepEqual(start(password).args, ['redis-server', '--requirepass', 'main-password']);
  });
}

test('a rejected password is reported without printing it', { skip: !SHELL }, () => {
  const { stderr } = start('not-a-hex-password-value');
  assert.match(stderr, /WATCHDOG_DB_MONITOR_PASSWORD/u);
  assert.doesNotMatch(stderr, /not-a-hex-password-value/u);
});

test('any other command runs untouched', { skip: !SHELL }, () => {
  assert.deepEqual(start(GOOD, ['redis-cli', 'ping']).args, ['redis-cli', 'ping']);
});
