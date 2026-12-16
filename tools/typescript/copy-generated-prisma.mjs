#!/usr/bin/env node
// Prisma's generated client under src/generated/prisma is plain JS that tsc
// never compiles (allowJs is off) — it is copied into dist/generated/prisma
// as-is. Under CommonJS this copy could run at container-build time, well
// after `npm run build`, because `require('../generated/prisma')` resolves an
// extensionless directory import fine either way. Node's ESM loader has no
// such fallback, so tsc-alias's `-f` pass (which adds the .js/`/index.js`
// extension by checking what exists on disk) needs dist/generated/prisma to
// already exist WHEN IT RUNS — this copy runs between the TypeScript compile
// and the import rewrite in every Prisma-backed service's build.
//
// build.mjs / finish-build.mjs call `copyGeneratedPrisma`; running this file
// directly does the same copy from the current folder.
import { cpSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function copyGeneratedPrisma(cwd = process.cwd()) {
  const source = join(cwd, 'src/generated');
  if (existsSync(source)) {
    cpSync(source, join(cwd, 'dist/generated'), { recursive: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  copyGeneratedPrisma();
}
