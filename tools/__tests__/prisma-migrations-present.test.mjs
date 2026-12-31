import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { baselineOf, databaseUrlVariable } from '../prisma/migrate-service.mjs';
import { historyProblems } from './helpers/prisma7-history.mjs';

// Rule 52: a service with a schema ships its migrations. file-generation-service had none until 2026-09-19: dev tables
// came from `db push`, while production's database held only the ledger, so every AI file request in production failed
// at its first insert.
const APPS = join(import.meta.dirname, '..', '..', 'apps');

const services = readdirSync(APPS).filter((app) =>
  existsSync(join(APPS, app, 'prisma', 'contract.prisma')),
);

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const folders = (path) =>
  readdirSync(path, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
const migrationsOf = (app) =>
  folders(join(APPS, app, 'prisma', 'migrations', 'app'))
    .filter((name) => name !== 'refs')
    .sort();

test('the check looks at every Prisma service', () => {
  assert.ok(services.length >= 19, `found only ${services.length} services with a contract`);
});

test('every service has one baseline and complete migration folders', () => {
  for (const app of services) {
    const names = migrationsOf(app);
    assert.doesNotThrow(() => baselineOf(names), app);
    for (const name of names) {
      for (const file of ['migration.json', 'ops.json']) {
        const path = join(APPS, app, 'prisma', 'migrations', 'app', name, file);
        assert.ok(existsSync(path), `${app}: ${name} has no ${file}`);
      }
    }
  }
});

test('every service has one unbroken chain of migrations, with its ref and snapshots', () => {
  for (const app of services) {
    const migrations = join(APPS, app, 'prisma', 'migrations');
    let head = null;
    for (const name of migrationsOf(app)) {
      const { from, to } = readJson(join(migrations, 'app', name, 'migration.json'));
      assert.equal(from, head, `${app}: ${name} does not follow the migration before it`);
      assert.ok(existsSync(join(migrations, 'snapshots', to)), `${app}: ${name} has no snapshot`);
      head = to;
    }
    const ref = readJson(join(migrations, 'app', 'refs', 'db.json')).hash;
    // Prisma plans the next migration from this ref: behind the last one, it would fork the history.
    assert.equal(ref, head, `${app}: refs/db.json is not at the last migration`);
  }
});

test('every service names the Prisma 7 migrations a database must have', () => {
  for (const app of services) {
    const { prisma7Migrations } = readJson(join(APPS, app, 'prisma', 'adoption.json'));
    // Empty for a service born on Prisma 8.
    assert.ok(Array.isArray(prisma7Migrations), app);
    for (const name of prisma7Migrations) assert.match(name, /^\d{14}_\w+$/u, app);
  }
});

test('the migration connects with the same variable the service requires', () => {
  for (const app of services) {
    const variable = databaseUrlVariable(readFileSync(join(APPS, app, 'prisma.config.ts'), 'utf8'));
    const appConfig = readFileSync(
      join(APPS, app, 'src', 'app', 'config', 'app.config.ts'),
      'utf8',
    );
    assert.match(
      appConfig,
      new RegExp(`^\\s*${variable}: z\\.string\\(\\)(?!.*optional)`, 'mu'),
      `${app}: AppConfig does not require ${variable}`,
    );
  }
});

const ROOT = join(APPS, '..');
const HISTORY = 'deprecated-prisma7-migrations';
const historyOf = (app) => join(APPS, app, HISTORY);
const adoptionOf = (app) => readJson(join(APPS, app, 'prisma', 'adoption.json'));
const gitLines = (args) =>
  execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);

test('the old Prisma 7 migrations are kept whole, as reference only', () => {
  for (const app of services) {
    const { prisma7Migrations } = adoptionOf(app);
    // A service born on Prisma 8 has no history to keep.
    if (prisma7Migrations.length === 0) continue;
    const history = historyOf(app);
    assert.deepEqual(folders(history).sort(), [...prisma7Migrations].sort(), app);
    for (const name of prisma7Migrations) {
      assert.ok(existsSync(join(history, name, 'migration.sql')), `${app}: ${name} has no SQL`);
    }
    for (const file of ['migration_lock.toml', 'schema.prisma', 'README.md']) {
      assert.ok(existsSync(join(history, file)), `${app}: ${file} is missing`);
    }
    const readme = readFileSync(join(history, 'README.md'), 'utf8');
    assert.match(readme, /REFERENCE ONLY/u, app);
    for (const [, link] of readme.matchAll(/\]\((\.\.[^)]+)\)/gu)) {
      assert.ok(existsSync(join(history, link)), `${app}: README link ${link} is broken`);
    }
  }
});

test('no file of the old history is added, edited or removed', () => {
  const problems = readdirSync(APPS).flatMap((app) => {
    const adoption = join(APPS, app, 'prisma', 'adoption.json');
    const expected = existsSync(adoption) ? readJson(adoption).prisma7Files : undefined;
    return historyProblems(historyOf(app), expected ?? {}).map((line) => `${app}: ${line}`);
  });
  assert.deepEqual(
    problems,
    [],
    `${HISTORY} is reference only and never changes:\n${problems.join('\n')}`,
  );
});

test('the checksum check sees an added, an edited and a removed file', (t) => {
  const copy = mkdtempSync(join(tmpdir(), 'claw-history-'));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  const app = 'claw-auth-service';
  const { prisma7Files, prisma7Migrations } = adoptionOf(app);
  cpSync(historyOf(app), copy, { recursive: true });
  const sql = `${prisma7Migrations[0]}/migration.sql`;
  const original = readFileSync(join(copy, sql), 'utf8').replaceAll('\r\n', '\n');

  // A Windows checkout is not an edit.
  writeFileSync(join(copy, sql), original.replaceAll('\n', '\r\n'));
  assert.deepEqual(historyProblems(copy, prisma7Files), []);

  writeFileSync(join(copy, 'extra.sql'), 'SELECT 1;\n');
  assert.deepEqual(historyProblems(copy, prisma7Files), ['added extra.sql']);
  rmSync(join(copy, 'extra.sql'));

  writeFileSync(join(copy, sql), `${original} `);
  assert.deepEqual(historyProblems(copy, prisma7Files), [`edited ${sql}`]);

  rmSync(join(copy, sql));
  assert.deepEqual(historyProblems(copy, prisma7Files), [`removed ${sql}`]);
});

test('no script, config, Dockerfile, workflow or service names the old history', () => {
  // `--untracked` so a new file fails before it is committed. The image check has to name what it refuses.
  const named = gitLines([
    'grep',
    '--untracked',
    '-lI',
    'prisma7-migrations',
    '--',
    '.',
    ':!*.md',
    ':!docs',
    ':!.ai',
  ]);
  assert.deepEqual(named.sort(), [
    // Text for an agent, like the *.md files: it repeats the warning.
    '.cursorrules',
    '.dockerignore',
    // One file is exempt from one heuristic rule of the secret scan: a prose comment looks like a key.
    '.gitleaks.toml',
    '.prettierignore',
    'tools/__tests__/prisma-migrations-present.test.mjs',
    'tools/docker/check-image-has-no-old-migrations.sh',
  ]);
});

test('no image can carry the old history', () => {
  const ignored = readFileSync(join(ROOT, '.dockerignore'), 'utf8').split(/\r?\n/u);
  const at = ignored.indexOf(`apps/*/${HISTORY}`);
  assert.ok(at >= 0, '.dockerignore does not exclude the folder');
  assert.ok(
    !ignored.slice(at + 1).some((line) => line.startsWith('!')),
    'a later line re-includes',
  );
  // Such a file would replace the root ignore file for its Dockerfile.
  assert.deepEqual(gitLines(['ls-files', '*Dockerfile*.dockerignore']), []);
  // The root ignore file only counts while every image is built from the root.
  for (const file of gitLines(['ls-files', 'docker/*.yml'])) {
    for (const [, context] of readFileSync(join(ROOT, file), 'utf8').matchAll(
      /^\s+context: (\S+)/gmu,
    )) {
      assert.equal(context, '..', `${file}: a build context outside the root`);
    }
  }
  const ci = readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(ci, /tools\/docker\/check-image-has-no-old-migrations\.sh/u);
});

test('nothing written for Prisma 7 is left or has come back from another branch', () => {
  const leftovers = readdirSync(APPS).flatMap((app) => {
    const prisma = join(APPS, app, 'prisma');
    const migrations = join(prisma, 'migrations');
    const found = [];
    if (existsSync(join(prisma, 'schema.prisma'))) found.push(`${app}/prisma/schema.prisma`);
    if (existsSync(migrations)) {
      for (const name of folders(migrations)) {
        if (/^\d+_/u.test(name) && existsSync(join(migrations, name, 'migration.sql'))) {
          found.push(`${app}/prisma/migrations/${name}/migration.sql`);
        }
      }
    }
    return found;
  });
  assert.deepEqual(
    leftovers,
    [],
    'a migration written for Prisma 7 on another branch is never applied by Prisma 8: redo it in Prisma 8 ' +
      `(contract.prisma, then prisma migration plan). See docs/11-runbooks/runbook-prisma-8-migration.md: ${leftovers.join(', ')}`,
  );
});
