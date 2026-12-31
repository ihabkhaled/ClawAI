#!/usr/bin/env node
// `npm run migrate:dev -- --name <what_changed>` in a service: writes the next migration from
// prisma/contract.prisma, then moves the `db` ref to it. Prisma plans from that ref, so leaving it behind
// would make the next migration start from an old schema and fork the history.
// Needs no database. Read the written migration.ts, then apply it with `npm run migrate`.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ORM_CLI = fileURLToPath(new URL('orm-cli.mjs', import.meta.url));
const MIGRATIONS = join(process.cwd(), 'prisma/migrations/app');

function run(script, args) {
  const { status } = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
  if (status !== 0) process.exit(status ?? 1);
}

const planned = () => new Set(readdirSync(MIGRATIONS).filter((name) => name !== 'refs'));

mkdirSync(MIGRATIONS, { recursive: true });
const before = planned();
run(fileURLToPath(new URL('emit-client.mjs', import.meta.url)), []);
run(ORM_CLI, ['migration', 'plan', ...process.argv.slice(2)]);
const [created] = [...planned()].filter((name) => !before.has(name));
if (created === undefined) console.warn('No schema change, so no migration was written.');
else run(ORM_CLI, ['migration', 'ref', 'set', 'db', created]);
