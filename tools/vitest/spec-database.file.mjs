// Gives a spec file that uses a database its own copy of the migrated one (spec-database.setup.mjs, which also
// drops the copies at the end). Vitest runs setup files again for each spec file.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect } from 'vitest';

const templateUrl = process.env['CLAW_SPEC_TEMPLATE_URL'];
delete process.env['CLAW_SPEC_DATABASE_URL'];

if (templateUrl) {
  const source = readFileSync(expect.getState().testPath, 'utf8');
  if (/specDatabaseUrl|CLAW_SPEC_DATABASE_URL/u.test(source)) {
    const url = new URL(templateUrl);
    const template = url.pathname.slice(1);
    const copy = `${template}_${randomBytes(4).toString('hex')}`;
    const { Client } = createRequire(`${process.cwd()}/package.json`)('pg');
    const client = new Client({ connectionString: process.env['CLAW_TEST_PG_URL'] });
    await client.connect();
    try {
      await client.query(`CREATE DATABASE ${copy} TEMPLATE ${template}`);
    } finally {
      await client.end();
    }
    url.pathname = `/${copy}`;
    process.env['CLAW_SPEC_DATABASE_URL'] = url.href;
  }
}
