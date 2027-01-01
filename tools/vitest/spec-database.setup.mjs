// Migrates one PostgreSQL database per suite run. Every spec file that uses a database then gets its own copy of
// it (spec-database.file.mjs), so specs that read a whole table never see the rows of another file.
//
//   CLAW_TEST_PG_URL       a server this file may create databases on (CI starts one; locally a throwaway container)
//   CLAW_SPEC_TEMPLATE_URL set here: the migrated database the copies are made from
//   CLAW_SPEC_DATABASE_URL set per spec file: its own copy
//
// Without CLAW_TEST_PG_URL nothing happens and the specs that need a database are skipped. It creates databases
// of its own and drops only those, so a server that holds other data is never touched.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { databaseUrlVariable } from '../prisma/migrate-service.mjs';

const MIGRATE = fileURLToPath(new URL('../prisma/migrate-service.mjs', import.meta.url));

export default async function setup(project) {
  const root = project.config.root;
  const config = join(root, 'prisma.config.ts');
  const serverUrl = process.env['CLAW_TEST_PG_URL'];
  if (!serverUrl || !existsSync(config)) return undefined;

  const driver = pathToFileURL(createRequire(join(root, 'package.json')).resolve('pg')).href;
  const { default: pg } = await import(/* @vite-ignore */ driver);
  const name = `claw_spec_${randomBytes(6).toString('hex')}`;
  const onServer = async (sql) => {
    const client = new pg.Client({ connectionString: serverUrl });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  };
  await onServer(`CREATE DATABASE ${name}`);
  const drop = async () => {
    const client = new pg.Client({ connectionString: serverUrl });
    await client.connect();
    try {
      const { rows } = await client.query(
        'SELECT datname FROM pg_database WHERE starts_with(datname, $1)',
        [name],
      );
      for (const { datname } of rows) {
        await client.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
      }
    } finally {
      await client.end();
    }
  };

  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  const variable = databaseUrlVariable(readFileSync(config, 'utf8'));
  const migrated = spawnSync(process.execPath, [MIGRATE], {
    cwd: root,
    env: { ...process.env, [variable]: url.href },
    encoding: 'utf8',
    windowsHide: true,
  });
  if (migrated.status !== 0) {
    await drop();
    throw new Error(`the spec database did not migrate:\n${migrated.stdout}${migrated.stderr}`);
  }
  process.env['CLAW_SPEC_TEMPLATE_URL'] = url.href;
  return drop;
}
