#!/usr/bin/env node
// Rehearses both ways back from the file studio on a THROWAWAY PostgreSQL with the REAL Prisma clients of the releases:
// release 1 only knows the new enum values, release 2 writes rows with them (expand, then use).
//
// For auth-service and file-generation-service:
//   1. release 1's migrations, then release 2's, then rows only release 2 writes; an empty database that gets all of
//      them at once ends up the same
//   2. back to release 1 with NO SQL file: its entrypoint has nothing to do and its client reads every row as it is
//   3. negative control: the client from before release 1 must fail on those rows, or this proof proves nothing
//   4. back to before release 1: run the rollback file twice, with the command of
//      docs/11-runbooks/runbook-convert-worker.md ("Rollback"); that client then runs the queries its image runs
//   5. roll forward (`prisma7 migrate deploy`, as the entrypoint does): every row is back byte for byte
//
// Release 1 is the commit that added its migration. While that is uncommitted, ROLLBACK_PROOF_RELEASE_1 names a folder
// with release 1's files, and HEAD is the release before it.
// One container with a random name, published on 127.0.0.1 only, always removed. No other container is touched.
//
// Usage: node scripts/qa/rollback-sql-proof.mjs     (exit 0 = every expectation held)

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';

import { repoPath } from '../../tools/lib/repo.mjs';

const IMAGE = process.env.ROLLBACK_PROOF_IMAGE ?? 'pgvector/pgvector:pg16-bookworm';
const CONTAINER = `rollback-proof-${randomBytes(4).toString('hex')}`;
const PASSWORD = randomBytes(12).toString('hex');
const PRISMA_CLI = repoPath('node_modules/@prisma/prisma7/build/prisma7.js');
const require = createRequire(import.meta.url);

// Under node_modules, so the generated clients find @prisma/client.
mkdirSync(repoPath('node_modules/.cache'), { recursive: true });
const work = mkdtempSync(repoPath('node_modules/.cache/rollback-proof-'));

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
    ...options,
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args[0]} ${args[1] ?? ''}: ${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

const git = (...args) => run('git', ['-C', repoPath('.'), ...args]);

/** Release 1's schema and migrations as a folder, and the commit of the release before it. */
function releaseOne({ app, expand }) {
  const prismaDir = `apps/${app}/prisma`;
  const migration = `${prismaDir}/migrations/${expand}/migration.sql`;
  const added = git('log', '-1', '--diff-filter=A', '--format=%H', '--', migration).trim();
  if (added === '') {
    const folder = process.env.ROLLBACK_PROOF_RELEASE_1 ?? '';
    assert.ok(
      existsSync(join(folder, migration)),
      `${expand} is not committed: set ROLLBACK_PROOF_RELEASE_1 to a folder with release 1`,
    );
    return { folder: join(folder, prismaDir), before: 'HEAD' };
  }
  const folder = join(work, `${app}-release-1-files`);
  for (const path of git('ls-tree', '-r', '--name-only', added, '--', prismaDir)
    .trim()
    .split('\n')) {
    const target = join(folder, path.slice(prismaDir.length + 1));
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, git('show', `${added}:${path}`));
  }
  return { folder, before: `${added}^` };
}

/** A folder like the one in the service's image: its schema, its migrations and its generated client. */
function releaseFolder(name, schema, migrations, url) {
  const dir = join(work, name);
  mkdirSync(join(dir, 'prisma'), { recursive: true });
  writeFileSync(
    join(dir, 'prisma/schema.prisma'),
    schema.replace(/output\s*=\s*"[^"]*"/u, 'output = "../client"'),
  );
  if (migrations !== null) {
    cpSync(migrations, join(dir, 'prisma/migrations'), { recursive: true });
  }
  writeFileSync(
    join(dir, 'prisma7.config.ts'),
    `import { defineConfig } from '@prisma/prisma7/config';\nexport default defineConfig({ schema: './prisma/schema.prisma', datasource: { url: ${JSON.stringify(url)} } });\n`,
  );
  prisma(dir, ['generate']);
  const { PrismaClient } = require(join(dir, 'client'));
  return { dir, client: new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }) };
}

/** The operator's command: `docker exec -i <database container> psql ... -1 -v ON_ERROR_STOP=1`. */
const runRollbackFile = (database, input) =>
  run(
    'docker',
    [
      'exec',
      '-i',
      CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      database,
      '-1',
      '-v',
      'ON_ERROR_STOP=1',
    ],
    { input },
  );

/** What a database is made of, without the random token newer pg_dump versions print. */
const structure = (database) =>
  run('docker', [
    'exec',
    CONTAINER,
    'pg_dump',
    '-U',
    'postgres',
    '--schema-only',
    database,
  ]).replaceAll(/^\\(?:un)?restrict .*$/gmu, '');

const prisma = (dir, args, input) =>
  run(process.execPath, [PRISMA_CLI, ...args], { cwd: dir, input });

/** Every row of the tables, as text: what "nothing was lost" is measured on. */
async function snapshot(db, tables) {
  const all = {};
  for (const table of tables) {
    const { rows } = await db.query(
      `SELECT to_jsonb(t)::text AS row FROM "${table}" t ORDER BY id`,
    );
    all[table] = rows.map(({ row }) => row);
  }
  return all;
}

const fileGeneration = {
  app: 'claw-file-generation-service',
  expand: '20261222110000_file_studio_formats_and_kinds',
  migration: '20261222120000_file_studio_kinds_and_settings',
  tables: ['file_generations', 'file_generation_assets', 'file_generation_events'],

  async write({ db, fresh }) {
    // id, format, kind, status, content
    const rows = [
      ['epub', 'EPUB', 'NICHE', 'COMPLETED', '# Cats'],
      ['png', 'PNG', 'VISUAL', 'COMPLETED', '{"chart":1}'],
      ['ics-failed', 'ICS', 'NICHE', 'FAILED', '{"events":[]}'],
      ['svg-queued', 'SVG', 'VISUAL', 'QUEUED', '{"chart":2}'],
      ['project', 'ZIP', 'PROJECT', 'COMPLETED', '{"files":[]}'],
      ['project-failed', 'ZIP', 'PROJECT', 'FAILED', '{"files":[1]}'],
      ['docx', 'DOCX', 'DOCUMENT', 'COMPLETED', '# Plain'],
      ['leaver', 'EPUB', 'NICHE', 'COMPLETED', '# Private'],
    ];
    for (const [id, format, kind, status, content] of rows) {
      const completed = status === 'COMPLETED';
      await fresh.fileGeneration.create({
        data: {
          id,
          userId: id === 'leaver' ? 'user-2' : 'user-1',
          prompt: `make ${id}`,
          content,
          format,
          kind,
          renderOptions: { sourceFileId: `src-${id}` },
          filename: `${id}.${format.toLowerCase()}`,
          title: id,
          provider: 'P',
          model: 'M',
          status,
          events: { create: [{ status, payloadJson: { format, kind } }] },
          ...(completed
            ? {
                assets: {
                  create: [
                    {
                      id: `asset-${id}`,
                      storageKey: `file-${id}`,
                      url: '/u',
                      downloadUrl: '/u',
                      mimeType: `test/${format.toLowerCase()}`,
                      sizeBytes: 5,
                      expiresAt: new Date(Date.now() + (id === 'png' ? -1 : 1) * 3_600_000),
                    },
                  ],
                },
              }
            : {}),
        },
      });
    }
    assert.equal(
      rows.length,
      await db.query('SELECT 1 FROM file_generations').then((r) => r.rowCount),
    );
  },

  /** The previous repository's own queries (file-generation.repository.ts at the previous release). */
  readAsPrevious: (old) =>
    old.fileGeneration.findMany({
      where: { userId: 'user-1' },
      orderBy: { createdAt: 'desc' },
      include: { assets: true },
      omit: { content: true },
    }),

  /** Release 1 sees every row as release 2 wrote it, so it can name a download and refuse to rebuild. */
  async useReleaseOne(one) {
    const list = await this.readAsPrevious(one);
    assert.deepEqual(
      Object.fromEntries(list.map(({ id, format, kind }) => [id, `${format} ${kind}`])),
      {
        epub: 'EPUB NICHE',
        png: 'PNG VISUAL',
        'ics-failed': 'ICS NICHE',
        'svg-queued': 'SVG VISUAL',
        project: 'ZIP PROJECT',
        'project-failed': 'ZIP PROJECT',
        docx: 'DOCX DOCUMENT',
      },
    );
    for (const { id } of list) {
      await one.fileGeneration.findUnique({ where: { id }, include: { assets: true } });
    }
    const [expired] = await one.fileGenerationAsset.findMany({
      where: { expiresAt: { lte: new Date() } },
    });
    assert.equal(expired.id, 'asset-png');
    await one.fileGenerationEvent.findMany();
  },

  async usePrevious({ old }) {
    const list = await this.readAsPrevious(old);
    assert.equal(list.length, 7, 'the whole list of the user');
    const byId = new Map(list.map((row) => [row.id, row]));
    // The file is still there to download, and its name says what it is: the previous image takes the last
    // extension off and puts the format's on, so "epub.epub.txt" downloads as "epub.epub.txt".
    assert.equal(byId.get('epub').assets[0].storageKey, 'file-epub');
    assert.equal(byId.get('epub').assets[0].mimeType, 'test/epub');
    assert.deepEqual(
      [byId.get('epub').format, byId.get('epub').filename],
      ['TXT', 'epub.epub.txt'],
    );
    assert.deepEqual(
      [byId.get('project').format, byId.get('project').filename],
      ['ZIP', 'project.zip'],
    );
    assert.deepEqual([byId.get('docx').format, byId.get('docx').filename], ['DOCX', 'docx.docx']);
    // No content: the previous image refuses to rebuild (409) and cannot make a wrong file from a specification.
    for (const id of ['epub', 'png', 'ics-failed', 'svg-queued', 'project', 'project-failed']) {
      const row = await old.fileGeneration.findUnique({ where: { id }, include: { assets: true } });
      assert.equal(row.content, null, id);
    }
    // A failed file retried by the previous image must come out empty, which file-service refuses.
    assert.equal(byId.get('project-failed').format, 'TXT');
    assert.equal(
      (await old.fileGeneration.findUnique({ where: { id: 'docx' } })).content,
      '# Plain',
    );

    // Its sweep still deletes bytes on time, and an account deletion still takes everything.
    const [expired] = await old.fileGenerationAsset.findMany({
      where: { expiresAt: { lte: new Date() } },
    });
    assert.equal(expired.id, 'asset-png');
    assert.equal((await old.fileGeneration.findUnique({ where: { id: 'png' } })).userId, 'user-1');
    await old.fileGenerationAsset.update({
      where: { id: 'asset-png' },
      data: { expiredAt: new Date(0) },
    });
    await old.fileGeneration.deleteMany({ where: { userId: 'user-2' } });
  },

  /** What must be there after the roll-forward: everything, with what the previous image did on purpose. */
  expected(before) {
    const kept = (table, id) =>
      before[table].filter((row) => !JSON.parse(row)[id]?.includes('leaver'));
    return {
      file_generations: kept('file_generations', 'id'),
      file_generation_assets: kept('file_generation_assets', 'id').map((row) =>
        row.includes('"asset-png"')
          ? row.replace('"expired_at": null', '"expired_at": "1970-01-01T00:00:00"')
          : row,
      ),
      file_generation_events: kept('file_generation_events', 'generation_id'),
    };
  },
};

const auth = {
  app: 'claw-auth-service',
  expand: '20261222100000_add_file_transform_feature',
  migration: '20261222100100_plan_file_transform_allowance',
  tables: ['plan_feature_rules', 'feature_usage_records'],

  async write({ db, fresh, dir }) {
    for (const id of ['user-1', 'user-2']) {
      await db.query(
        `INSERT INTO users (id, email, username, password_hash, updated_at) VALUES ($1, $2, $1, 'x', now())`,
        [id, `${id}@example.test`],
      );
    }
    for (const slug of ['free', 'custom', 'retired']) {
      await fresh.plan.create({ data: { id: slug, slug, name: slug } });
    }
    await db.query(
      readFileSync(join(dir, `prisma/migrations/${this.migration}/migration.sql`), 'utf8'),
    );
    // The number an administrator chose for one plan.
    await fresh.planFeatureRule.update({
      where: { planId_feature: { planId: 'custom', feature: 'FILE_TRANSFORM' } },
      data: { limit: 7 },
    });
    await fresh.planFeatureRule.create({
      data: {
        planId: 'free',
        feature: 'FILE_GENERATION',
        accessMode: 'LIMITED',
        limit: 3,
        window: 'DAY',
      },
    });
    for (const [id, userId, feature, state] of [
      ['u1', 'user-1', 'FILE_TRANSFORM', 'CONSUMED'],
      ['u2', 'user-1', 'FILE_TRANSFORM', 'RESERVED'],
      ['u3', 'user-1', 'WEB_SEARCH', 'CONSUMED'],
      ['u4', 'user-2', 'FILE_TRANSFORM', 'CONSUMED'],
      // The table has no foreign key: a row of an account that is already gone must not stop the file.
      ['u5', 'user-gone', 'FILE_TRANSFORM', 'CONSUMED'],
    ]) {
      await fresh.featureUsageRecord.create({
        data: {
          id,
          userId,
          planId: 'free',
          feature,
          window: 'DAY',
          periodKey: '2026-12-22',
          requestId: `r-${id}`,
          state,
          consumedAt: state === 'CONSUMED' ? new Date() : null,
        },
      });
    }
  },

  readAsPrevious: (old) =>
    Promise.all([
      old.plan.findMany({ include: { featureRules: true } }),
      // admin-usage-analytics.repository.ts tools()
      old.featureUsageRecord.groupBy({
        by: ['feature'],
        where: { state: 'CONSUMED' },
        _count: true,
      }),
    ]),

  /** Each of the two reads fails on its own: the plan rows and the usage rows are two gaps. */
  controls: [
    (old) => old.plan.findMany({ include: { featureRules: true } }),
    (old) =>
      old.featureUsageRecord.groupBy({
        by: ['feature'],
        where: { state: 'CONSUMED' },
        _count: true,
      }),
  ],

  /** Release 1 reads every plan with its numbers, and the administrators' usage page. */
  async useReleaseOne(one) {
    const [plans, usage] = await this.readAsPrevious(one);
    const limitOf = (id, feature) =>
      plans.find((plan) => plan.id === id).featureRules.find((rule) => rule.feature === feature)
        ?.limit;
    assert.deepEqual(plans.map(({ id }) => id).sort(), ['custom', 'free', 'retired']);
    assert.equal(limitOf('custom', 'FILE_TRANSFORM'), 7, "the administrator's own number");
    assert.equal(limitOf('free', 'FILE_GENERATION'), 3);
    assert.deepEqual(
      new Map(usage.map(({ feature, _count }) => [feature, _count])),
      new Map([
        ['FILE_TRANSFORM', 3],
        ['WEB_SEARCH', 1],
      ]),
    );
    assert.equal(await one.featureUsageRecord.count({ where: { userId: 'user-1' } }), 3);
    assert.equal((await one.featureUsageRecord.findMany()).length, 5);
  },

  async usePrevious({ old }) {
    const [plans, usage] = await this.readAsPrevious(old);
    assert.deepEqual(plans.map(({ id }) => id).sort(), ['custom', 'free', 'retired']);
    assert.deepEqual(
      plans.flatMap(({ featureRules }) => featureRules.map(({ feature }) => feature)),
      ['FILE_GENERATION'],
    );
    assert.deepEqual(usage, [{ _count: 1, feature: 'WEB_SEARCH' }]);
    await old.plan.delete({ where: { id: 'retired' } });
    await old.featureUsageRecord.deleteMany({ where: { userId: 'user-2' } });
    await old.user.delete({ where: { id: 'user-2' } });
  },

  expected: (before) => ({
    plan_feature_rules: before.plan_feature_rules.filter((row) => !row.includes('"retired"')),
    feature_usage_records: before.feature_usage_records.filter(
      (row) => !/"user-(?:2|gone)"/u.test(row),
    ),
  }),
};

async function rehearse(service, port) {
  const database = service.app.replaceAll('-', '_');
  const url = `postgresql://postgres:${PASSWORD}@127.0.0.1:${port}/${database}`;
  run('docker', ['exec', CONTAINER, 'createdb', '-U', 'postgres', database]);
  const migrations = `apps/${service.app}/prisma/migrations`;
  const schema = `apps/${service.app}/prisma/schema.prisma`;
  const { folder, before: previous } = releaseOne(service);
  const one = releaseFolder(
    `${database}-release-1`,
    readFileSync(join(folder, 'schema.prisma'), 'utf8'),
    join(folder, 'migrations'),
    url,
  );
  const next = releaseFolder(
    `${database}-next`,
    readFileSync(repoPath(schema), 'utf8'),
    repoPath(migrations),
    url,
  );
  const old = releaseFolder(
    `${database}-previous`,
    git('show', `${previous}:${schema}`),
    null,
    url,
  );
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  try {
    prisma(one.dir, ['migrate', 'deploy']);
    await service.readAsPrevious(one.client);
    const added = prisma(next.dir, ['migrate', 'deploy']);
    assert.match(added, new RegExp(service.migration, 'u'), 'release 2 brings the rows');
    assert.doesNotMatch(added, new RegExp(service.expand, 'u'), 'release 1 brought the values');
    const context = { db, dir: next.dir, fresh: next.client, old: old.client };
    await service.write(context);
    const before = await snapshot(db, service.tables);

    assert.match(prisma(one.dir, ['migrate', 'deploy']), /No pending migrations/u);
    await service.useReleaseOne(one.client);
    assert.match(prisma(next.dir, ['migrate', 'deploy']), /No pending migrations/u);
    assert.deepEqual(await snapshot(db, service.tables), before);
    console.log(`${service.app}: back to release 1 with no SQL file, its client reads every row`);

    const empty = `${database}_empty`;
    run('docker', ['exec', CONTAINER, 'createdb', '-U', 'postgres', empty]);
    const all = releaseFolder(
      empty,
      readFileSync(repoPath(schema), 'utf8'),
      repoPath(migrations),
      url.replace(/[^/]+$/u, empty),
    );
    prisma(all.dir, ['migrate', 'deploy']);
    await all.client.$disconnect();
    assert.equal(structure(empty), structure(database), 'one release or two, the same database');
    console.log(`${service.app}: an empty database that gets both releases at once is the same`);

    for (const read of service.controls ?? [service.readAsPrevious]) {
      await assert.rejects(
        read(old.client),
        /not found in enum/u,
        'the previous client must fail here',
      );
    }
    console.log(
      `${service.app}: before, the client from before release 1 (${previous}) fails on these rows`,
    );

    const sql = readFileSync(repoPath(`scripts/rollback/${service.migration}.sql`), 'utf8');
    runRollbackFile(database, sql);
    const once = await snapshot(db, service.tables);
    runRollbackFile(database, sql);
    assert.deepEqual(await snapshot(db, service.tables), once, 'a second run changes nothing');
    await service.usePrevious(context);
    console.log(
      `${service.app}: rolled back before release 1 with the SQL file, that client reads everything`,
    );

    for (const round of [1, 2]) {
      const applied = prisma(next.dir, ['migrate', 'deploy']);
      assert.match(applied, new RegExp(service.migration, 'u'), 'the migration runs again');
      assert.deepEqual(
        await snapshot(db, service.tables),
        service.expected(before),
        `round ${round}`,
      );
      const { rows } = await db.query(
        `SELECT tablename FROM pg_tables WHERE tablename LIKE 'rolled_back_%'`,
      );
      assert.deepEqual(rows, [], 'nothing is left behind');
      if (round === 1) {
        runRollbackFile(database, sql);
        await service.readAsPrevious(old.client);
      }
    }
    console.log(`${service.app}: rolled forward twice, every row is back as it was`);

    // A release that failed before its migration ran: the file must do nothing, and not fail.
    const early = `${database}_early`;
    run('docker', ['exec', CONTAINER, 'createdb', '-U', 'postgres', early]);
    const earlyUrl = url.replace(/[^/]+$/u, early);
    const untouched = releaseFolder(
      `${database}-early`,
      git('show', `${previous}:${schema}`),
      null,
      earlyUrl,
    );
    prisma(untouched.dir, ['db', 'push']);
    const earlyDb = new pg.Client({ connectionString: earlyUrl });
    await earlyDb.connect();
    await earlyDb.query('CREATE TABLE _prisma_migrations (migration_name text)');
    await earlyDb.end();
    runRollbackFile(early, sql);
    await service.readAsPrevious(untouched.client);
    await untouched.client.$disconnect();
    console.log(`${service.app}: a database the migration never reached is left alone`);
  } finally {
    await db.end();
    await next.client.$disconnect();
    await one.client.$disconnect();
    await old.client.$disconnect();
  }
}

try {
  run('docker', [
    'run',
    '-d',
    '--rm',
    '--name',
    CONTAINER,
    '-p',
    '127.0.0.1::5432',
    '--memory',
    '512m',
    '-e',
    `POSTGRES_PASSWORD=${PASSWORD}`,
    IMAGE,
  ]);
  const port = run('docker', ['port', CONTAINER, '5432/tcp']).trim().split(':').pop();
  // The image starts a temporary server first; only the final one listens on TCP.
  const deadline = Date.now() + 90_000;
  while (
    spawnSync('docker', ['exec', CONTAINER, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], {
      windowsHide: true,
    }).status !== 0
  ) {
    assert.ok(Date.now() < deadline, 'PostgreSQL did not start');
    await sleep(500);
  }
  await rehearse(fileGeneration, port);
  await rehearse(auth, port);
  console.log('PASS');
} finally {
  spawnSync('docker', ['rm', '-f', '-v', CONTAINER], { windowsHide: true });
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
