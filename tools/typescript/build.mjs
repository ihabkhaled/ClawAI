#!/usr/bin/env node
// A workspace build in one command: the native TypeScript 7 compiler, then finish-build
// (import rewriting). Replaces
//   run-ts7.mjs -p tsconfig.build.json && tsc-alias -p tsconfig.build.json -f
// which started three Node processes; this starts one, plus the compiler.
//
// Usage (from a workspace folder): node ../../tools/typescript/build.mjs [-p tsconfig.build.json]
import { finishBuild } from './finish-build.mjs';
import { runCompiler } from './native-tsc.mjs';

const args = process.argv.slice(2);
const flag = args.indexOf('-p');
const project = flag === -1 ? 'tsconfig.build.json' : args[flag + 1];

const status = runCompiler(flag === -1 ? ['-p', project, ...args] : args);
process.exit(status === 0 ? finishBuild({ project }) : status);
