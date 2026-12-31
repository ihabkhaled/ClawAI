#!/usr/bin/env node
// The step after the TypeScript compile: rewrite aliases and add `.js` / `/index.js` to relative
// imports. It is `tsc-alias -p <tsconfig> -f` written to run in-process (rewrite-imports.mjs).
//
// When a tsconfig is not one that port is proven for, the real tsc-alias runs instead, so
// the dist is the same either way. The Prisma 8 client is TypeScript plus a JSON contract, so the
// compiler emits it and nothing is copied.
//
// Usage (from a workspace folder): node ../../tools/typescript/finish-build.mjs -p tsconfig.build.json
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { rewriteImports, UnsupportedConfig } from './rewrite-imports.mjs';

/** Runs the real tsc-alias. Used only when rewrite-imports.mjs says it is not sure. */
function runTscAlias(project, cwd) {
  const require = createRequire(join(cwd, 'package.json'));
  const packageJson = require.resolve('tsc-alias/package.json', {
    paths: [cwd, dirname(fileURLToPath(import.meta.url))],
  });
  const bin = join(dirname(packageJson), 'dist', 'bin', 'index.js');
  const result = spawnSync(process.execPath, [bin, '-p', project, '-f'], { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

/** Finishes a build in `cwd`. Returns the process exit code. */
export function finishBuild({ project = 'tsconfig.build.json', cwd = process.cwd() } = {}) {
  try {
    rewriteImports(resolve(cwd, project));
    return 0;
  } catch (error) {
    if (!(error instanceof UnsupportedConfig)) throw error;
    console.warn(`finish-build: ${error.message}; running tsc-alias instead`);
    return runTscAlias(project, cwd);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const flag = process.argv.indexOf('-p');
  process.exit(
    finishBuild({ project: flag === -1 ? 'tsconfig.build.json' : process.argv[flag + 1] }),
  );
}
