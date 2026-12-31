#!/usr/bin/env node
// Which Prisma 7 schemas can Prisma 8 already read? (ADR-360)
//
// Prisma 8 is installed into a throwaway folder outside the repo, never into the workspace: as an
// optional peer of @prisma/client it would otherwise ship in every production image. Each
// schema.prisma is copied there and `contract emit` reads it. No database is contacted.
//
// Exit 1 when a schema stops being readable, or when a known blocker is gone and must be delisted.

import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { repoPath } from '../lib/repo.mjs';

const PRISMA8 = '8.0.1';

// Service -> the error code Prisma 8 stops with today, and why the schema is not edited to suit it.
const BLOCKED = {
  // The two pg_trgm search indexes name an operator class. Prisma 8 has none, and a GIN index on
  // text does not exist without one, so removing it would lose the report search indexes.
  'claw-research-service': 'PSL.PRISMA7_INDEX_ARGUMENT_UNSUPPORTED',
};

const CONFIG = `import { definePrismaConfig } from 'prisma/config';
import { defineConfig, postgres16, postgresDriver, prisma7Schema } from '@prisma/orm-postgres/config';
export default definePrismaConfig({
  orm: defineConfig({
    contract: prisma7Schema('schema.prisma', { requiredCapabilities: [...postgres16, ...postgresDriver] }),
    output: 'out',
  }),
});
`;

const run = (command, args, options) =>
  spawnSync(command, args, { encoding: 'utf8', windowsHide: true, ...options });

const work = mkdtempSync(join(tmpdir(), 'prisma8-readiness-'));
let failed = 0;
try {
  writeFileSync(join(work, 'package.json'), '{"private":true,"type":"module"}\n');
  const install = run(
    'npm',
    ['install', '--ignore-scripts', '--no-audit', '--no-fund', `prisma@${PRISMA8}`],
    { cwd: work, shell: process.platform === 'win32' },
  );
  if (install.status !== 0)
    throw new Error(`prisma@${PRISMA8} did not install:\n${install.stderr}`);
  const cli = join(work, 'node_modules', 'prisma', 'dist', 'prisma.js');

  for (const service of readdirSync(repoPath('apps')).sort()) {
    const schema = repoPath('apps', service, 'prisma', 'schema.prisma');
    if (!existsSync(schema)) continue;
    const dir = join(work, service);
    mkdirSync(dir);
    cpSync(schema, join(dir, 'schema.prisma'));
    writeFileSync(join(dir, 'prisma.config.ts'), CONFIG);
    const result = run(process.execPath, [cli, 'contract', 'emit'], { cwd: dir });
    const ready = result.status === 0 && existsSync(join(dir, 'out', 'contract.json'));
    const output = `${result.stdout}${result.stderr}`;
    const codes = [...new Set(output.match(/PSL\.[A-Z0-9_]+/gu) ?? [])];
    const blocker = BLOCKED[service];
    const expected = blocker === undefined ? ready : !ready && codes.join() === blocker;
    if (!expected) failed += 1;
    const state = ready ? 'ready' : `not readable (${codes.join(', ') || 'no error code'})`;
    console.log(
      `${expected ? 'ok  ' : 'FAIL'} ${service}: ${state}${blocker ? ' [known blocker]' : ''}`,
    );
    if (!expected && !ready) console.log(output);
  }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5 });
}
process.exitCode = failed > 0 ? 1 : 0;
