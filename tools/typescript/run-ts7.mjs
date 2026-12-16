#!/usr/bin/env node
// Runs the native TypeScript 7 compiler with the given arguments. The compiler
// is started directly (see native-tsc.mjs), not through `typescript7/bin/tsc`.
import { execCompiler } from './native-tsc.mjs';

execCompiler(process.argv.slice(2));
