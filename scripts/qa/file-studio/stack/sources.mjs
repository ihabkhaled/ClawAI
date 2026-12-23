// Which services run older code than this tree: a build is compared with the newest source file it was made from.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const PRODUCT = /\.(?:ts|mts|mjs|cjs|js|json|prisma|sql|sh)$/u;
const TEST = /(?:^|[\\/])(?:__tests__|__fixtures__|node_modules|dist|coverage|generated)(?:[\\/]|$)|\.(?:test|spec)\.\w+$/u;

/** The service itself and every `@claw/*` package it needs, directly or through another one. */
export function sourceRoots(root, service) {
  const app = path.join('apps', `claw-${service}`);
  const roots = [app];
  for (const dir of roots) {
    const { dependencies = {} } = JSON.parse(readFileSync(path.join(root, dir, 'package.json'), 'utf8'));
    for (const name of Object.keys(dependencies).filter((one) => one.startsWith('@claw/'))) {
      const next = path.join('packages', name.slice('@claw/'.length));
      if (!roots.includes(next)) roots.push(next);
    }
  }
  return roots;
}

function filesOf(root, dir) {
  const own = ['package.json', 'Dockerfile'].map((name) => path.join(dir, name)).filter((file) => existsSync(path.join(root, file)));
  const nested = ['src', 'prisma'].filter((name) => existsSync(path.join(root, dir, name))).flatMap((name) =>
    readdirSync(path.join(root, dir, name), { recursive: true }).map((file) => path.join(dir, name, file)),
  );
  return [...own, ...nested.filter((file) => PRODUCT.test(file) && !TEST.test(file))];
}

/** Source files changed after `builtAt` (ms), newest first. A file that vanished while we looked is skipped. */
export function changedSince(root, service, builtAt) {
  return sourceRoots(root, service)
    .flatMap((dir) => filesOf(root, dir))
    .map((file) => ({ file: file.replaceAll('\\', '/'), at: statSync(path.join(root, file), { throwIfNoEntry: false })?.mtimeMs ?? 0 }))
    .filter(({ at }) => at > builtAt)
    .toSorted((a, b) => b.at - a.at);
}
