#!/usr/bin/env node
// Runs typecheck with TypeScript 7's native `tsc` (package "typescript7", an
// npm alias for typescript@^7.0.2) instead of the old @typescript/native-preview
// (tsgo) package, which is gone now that TS7 ships tsc natively.
//
// "typescript" (^6.0.3) stays installed alongside it because @typescript-eslint
// still caps its peer range at <6.1.0. Both packages declare a bin literally
// named `tsc`, so npm can only link one of them into node_modules/.bin — which
// one wins is undefined. We sidestep that by resolving the native compiler
// binary of typescript7 ourselves and starting it directly; the shared helper
// falls back to typescript7's own bin/tsc when the binary cannot be found.
import { execCompiler } from '../../../tools/typescript/native-tsc.mjs';

execCompiler(process.argv.slice(2), import.meta.url);
