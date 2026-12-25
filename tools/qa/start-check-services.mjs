#!/usr/bin/env node
// Which service images .github/workflows/start-check.yml starts (rules/44 section 7).
//   node tools/qa/start-check-services.mjs --all
//   node tools/qa/start-check-services.mjs <before-sha> <after-sha>
// A push checks only the services whose own folder changed: a shared package would mean every image, which is the
// nightly run's job. Prints a JSON list of compose service names.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NAMES = '[a-z0-9-]+-service|convert-worker|security-watchdog';
const SERVICE_DIR = new RegExp(`^claw-(${NAMES})$`);
const SERVICE_FILE = new RegExp(`^apps/claw-(${NAMES})/`);

export function listServices(appsDir = join(root, 'apps')) {
  return readdirSync(appsDir)
    .filter((dir) => SERVICE_DIR.test(dir) && existsSync(join(appsDir, dir, 'Dockerfile')))
    .map((dir) => dir.replace(SERVICE_DIR, '$1'))
    .sort();
}

/** Services with a changed file in their own folder; a Markdown file cannot change a start. */
export function changedServices(files, services) {
  const touched = new Set(
    files.filter((file) => !file.endsWith('.md')).map((file) => SERVICE_FILE.exec(file)?.[1]),
  );
  return services.filter((service) => touched.has(service));
}

/** Nothing to compare with (a new branch, a forced push) selects nothing: the nightly run covers it. */
export function select(args, services, diff) {
  if (args[0] === '--all') return services;
  const [before = '', after = ''] = args;
  if (!/^[0-9a-f]{40}$/.test(before) || /^0+$/.test(before) || !/^[0-9a-f]{40}$/.test(after)) {
    return [];
  }
  try {
    return changedServices(diff(before, after), services);
  } catch {
    return [];
  }
}

function gitDiff(before, after) {
  const options = { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 };
  return execFileSync('git', ['diff', '--name-only', before, after], options).split('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(select(process.argv.slice(2), listServices(), gitDiff)));
}
