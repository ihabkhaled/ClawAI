// Starts a production build from an empty `.next`, except `.next/cache`.
//
// `.next/cache` holds the compiler cache (webpack's persistent cache, SWC output). It is keyed by the
// content of every input, so keeping it only makes the next build faster; it cannot ship a stale page.
// Everything else in `.next` is last build's output and is removed so none of it can survive into
// this one. `npm run clear-cache` (used by `dev`) still removes the whole folder.
import { readdir, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const frontendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const nextDirectory = join(frontendRoot, '.next');
const KEEP = 'cache';

if (dirname(nextDirectory) !== frontendRoot) {
  throw new Error('Refusing to clear a build output outside the frontend workspace');
}

const entries = await readdir(nextDirectory).catch((error) => {
  if (error.code === 'ENOENT') return [];
  throw error;
});

await Promise.all(
  entries
    .filter((name) => name !== KEEP)
    .map((name) => rm(join(nextDirectory, name), { force: true, recursive: true })),
);
