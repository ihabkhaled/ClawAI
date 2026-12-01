#!/usr/bin/env node
// Runs inside a production image build (ADR-246). The runtime tree is installed
// with `npm ci --omit=dev`, so a package that only a devDependency brought in is
// gone. A static import would fail at boot; a lazy `await import()` or
// `require()` would fail much later, on the one request that needs it. This
// reads the shipped JavaScript and fails the BUILD when any bare specifier has
// no package to resolve to from the file that names it.
//
//   node verify-runtime-imports.mjs /app/dist /app/packages [more dirs]
//
// Only Node builtins: it must run in a bare runtime image.

import console from 'node:console';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const SCRIPT_FILE = /\.(?:js|mjs|cjs)$/u;
const SKIPPED_DIRECTORIES = new Set(['node_modules', '__tests__', 'src', 'coverage']);
const SKIPPED_FILES = /(?:\.(?:spec|test)\.[cm]?js$|(?:^|[\\/])(?:eslint|vitest)\.config\.)/u;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/u;
const SPECIFIERS = [
  /^\s*(?:import|export)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/gu,
  /^\s*\}\s*from\s*['"]([^'"]+)['"]/gu,
  /^\s*import\s*['"]([^'"]+)['"]/gu,
  /(?<![.\w$])(?:require|import)\(\s*['"]([^'"]+)['"]\s*\)/gu,
];
const PACKAGE_NAME = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/iu;

/** `@scope/name/sub/path` -> `@scope/name`; null for anything that is not a package. */
export function packageNameOf(specifier) {
  if (/^[./#]/u.test(specifier) || specifier.includes(':') || isBuiltin(specifier)) return null;
  const parts = specifier.split('/');
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
  return PACKAGE_NAME.test(name) ? name : null;
}

export function specifiersIn(source) {
  const found = new Set();
  for (const line of source.split('\n')) {
    if (COMMENT_LINE.test(line)) continue;
    for (const pattern of SPECIFIERS) {
      for (const match of line.matchAll(pattern)) found.add(match[1]);
    }
  }
  return [...found];
}

/** Node's own lookup: the nearest `node_modules/<name>` walking up from the file. */
export function isInstalled(name, fromDirectory) {
  let directory = fromDirectory;
  for (;;) {
    if (existsSync(join(directory, 'node_modules', name, 'package.json'))) return true;
    const parent = dirname(directory);
    if (parent === directory) return false;
    directory = parent;
  }
}

function scriptFiles(root) {
  if (!existsSync(root)) return [];
  if (statSync(root).isFile()) return SCRIPT_FILE.test(root) ? [root] : [];
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory() && SKIPPED_DIRECTORIES.has(entry.name)) return [];
    const path = join(root, entry.name);
    if (entry.isDirectory()) return scriptFiles(path);
    return SCRIPT_FILE.test(entry.name) && !SKIPPED_FILES.test(path) ? [path] : [];
  });
}

export function missingImports(roots) {
  const missing = new Map();
  let files = 0;
  for (const root of roots) {
    for (const file of scriptFiles(resolve(root))) {
      files += 1;
      for (const specifier of specifiersIn(readFileSync(file, 'utf8'))) {
        const name = packageNameOf(specifier);
        if (name === null || missing.has(name) || isInstalled(name, dirname(file))) continue;
        missing.set(name, file);
      }
    }
  }
  return { files, missing };
}

function main(roots) {
  const { files, missing } = missingImports(roots);
  if (files === 0) {
    console.error(`verify-runtime-imports: no JavaScript under ${roots.join(', ')}`);
    process.exit(1);
  }
  if (missing.size > 0) {
    console.error('verify-runtime-imports: the runtime image cannot resolve:');
    for (const [name, file] of missing) console.error(`  ${name}  (imported by ${file})`);
    console.error('Declare each one in "dependencies" of the workspace that imports it.');
    process.exit(1);
  }
  console.log(`verify-runtime-imports: every package import in ${files} files resolves`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2));
}
