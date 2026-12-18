#!/usr/bin/env node
// Builds a TEST-ONLY copy of the frontend for the Deep research browser lane. Since the public launch
// (2026-12-18) the code launch key (deep-research-marketing.constants.ts) is committed as true; a tree
// that still has it false is flipped for the build and put back afterwards. /api/v1 is rewritten to the
// fake API (see fake-api.mts).
//   node build.mjs      (heavy: run through `npm run slice:queue --`)
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, '../../../apps/claw-frontend');
const KEY_FILE = resolve(APP, 'src/constants/deep-research-marketing.constants.ts');
const OFF = 'export const DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED = false;';
const ON = 'export const DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED = true;';

const original = readFileSync(KEY_FILE, 'utf8');
if (!original.includes(OFF) && !original.includes(ON))
  throw new Error('launch key is not in the expected committed state');
writeFileSync(KEY_FILE, original.replace(OFF, ON));
let status = 1;
try {
  const result = spawnSync('npx', ['next', 'build', '--webpack'], {
    cwd: APP,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      NEXT_PUBLIC_API_URL: '',
      NEXT_TELEMETRY_DISABLED: '1',
      NODE_OPTIONS: '--max-old-space-size=6144',
    },
  });
  status = result.status ?? 1;
} finally {
  writeFileSync(KEY_FILE, original);
}
if (status !== 0) process.exit(status);
const standalone = resolve(APP, '.next/standalone/apps/claw-frontend');
if (!existsSync(standalone)) throw new Error('next build made no standalone output');
cpSync(resolve(APP, '.next/static'), resolve(standalone, '.next/static'), { recursive: true });
if (existsSync(resolve(APP, 'public')))
  cpSync(resolve(APP, 'public'), resolve(standalone, 'public'), { recursive: true });
console.log('built: standalone server ready (launch key ON in this build only)');
