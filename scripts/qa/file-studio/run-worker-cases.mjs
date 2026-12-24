#!/usr/bin/env node
/**
 * Runs the file studio case files against a real convert worker: one throwaway container with the
 * limits of docker/docker-compose.prod.services.yml, no network, the real HTTP protocol and client.
 *
 *   docker build --build-arg NODE_VERSION=$(cat .nvmrc) -f apps/claw-convert-worker/Dockerfile -t claw-convert-worker:smoke .
 *   node scripts/qa/file-studio/run-worker-cases.mjs audio
 *
 * A family is `cases/<family>.mjs`: `export async function run(kit)`. The kit is worker-kit.mjs.
 * An optional `cases/<family>.inspect.mjs` opens the outputs with other programs afterwards:
 * `export const packages = ['sox']` (Debian) and `export async function run(kit, outputs)`.
 *
 *   --image <name>   worker image (claw-convert-worker:smoke)
 *   --dist <dir>     a compiled worker to use instead of the one in the image
 *   --only <text>    only the cases whose name contains the text
 *   --out <dir>      where every output is copied (a temporary directory)
 *   --keep           leave the container running
 *   --plant-tool     leave a real ffmpeg running before the final check, which must then FAIL (checks the check)
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const nodeVersion = readFileSync(path.resolve(here, '../../../.nvmrc'), 'utf8').trim();
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    image: { type: 'string', default: 'claw-convert-worker:smoke' },
    dist: { type: 'string' },
    only: { type: 'string', default: '' },
    out: { type: 'string' },
    keep: { type: 'boolean', default: false },
    'plant-tool': { type: 'boolean', default: false },
  },
});
const [family] = positionals;
if (!family || !existsSync(path.join(here, 'cases', `${family}.mjs`))) {
  console.error('usage: run-worker-cases.mjs <family> (a file in scripts/qa/file-studio/cases)');
  process.exit(2);
}

const out = path.resolve(values.out ?? mkdtempSync(path.join(tmpdir(), `fsfam-${family}-`)));
mkdirSync(out, { recursive: true });
// The worker runs as its own user.
chmodSync(out, 0o777);
const name = `fsfam-${family}-${String(process.pid)}`;

function docker(args, options = {}) {
  return spawnSync('docker', args, { encoding: 'utf8', windowsHide: true, ...options });
}
const mount = (from, to, mode) => ['-v', `${path.resolve(from)}:${to}:${mode}`];

function start() {
  const run = docker([
    ...['run', '-d', '--name', name, '--init', '--read-only', '--network', 'none'],
    ...['--tmpfs', '/tmp:size=512m,mode=1777', '--cpus', '2', '--memory', '2g'],
    ...['--memory-swap', '2g', '--pids-limit', '256', '--cap-drop', 'ALL'],
    ...['--security-opt', 'no-new-privileges:true'],
    ...mount(here, '/qa', 'ro'),
    ...mount(out, '/out', 'rw'),
    ...(values.dist ? mount(values.dist, '/app/dist', 'ro') : []),
    values.image,
  ]);
  if (run.status !== 0) throw new Error(run.stderr);
  const probe =
    "fetch('http://127.0.0.1:4023/api/v1/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))";
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (docker(['exec', name, 'node', '-e', probe]).status === 0) return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1000);
  }
  throw new Error(`the worker never answered its health check\n${docker(['logs', name]).stderr}`);
}

/** Exits non-zero when a case failed. */
function cases() {
  const inside = ['node', '/qa/worker-kit.mjs', family, values.only];
  return docker(['exec', name, ...inside], { stdio: 'inherit' }).status;
}

/**
 * The programs of the worker still alive, read from /proc inside the container: the image has no `pgrep`
 * or `ps`. A name is the process's own `comm`, so the shell that asks is never counted. A program that
 * is being killed gets a moment to go.
 */
const TOOLS = [
  'ffmpeg',
  'ffprobe',
  'qpdf',
  'pdftotext',
  'pdftoppm',
  'pdfinfo',
  'pdfimages',
  'tesseract',
];
TOOLS.push('7zz', 'bsdtar', 'heif-convert', 'soffice', 'soffice.bin', 'oosplash');
const LISTING = `const fs=require('node:fs');const tools=new Set(${JSON.stringify(TOOLS)});
const found=[];for(const id of fs.readdirSync('/proc')){if(!/^\\d+$/.test(id))continue;
try{const comm=fs.readFileSync('/proc/'+id+'/comm','utf8').trim();if(tools.has(comm))found.push(comm+':'+id)}catch{}}
console.log(found.join(' '))`;

function leftTools() {
  let found = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const listed = docker(['exec', name, 'node', '-e', LISTING]);
    if (listed.status !== 0) throw new Error(`the leftover-tool listing failed: ${listed.stderr}`);
    found = listed.stdout.trim().split(/\s+/).filter(Boolean);
    if (found.length === 0) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
  return found;
}

/** Memory and what a finished run must not leave behind. */
function aftermath() {
  const read = (command) => docker(['exec', name, 'sh', '-c', command]).stdout.trim();
  if (values['plant-tool']) {
    docker([
      'exec',
      '-d',
      name,
      'ffmpeg',
      '-v',
      'quiet',
      '-f',
      'lavfi',
      '-i',
      'testsrc',
      '-f',
      'null',
      '-',
    ]);
  }
  const peak = Math.round(Number(read('cat /sys/fs/cgroup/memory.peak') || 0) / 1_048_576);
  const kills = read("sed -n 's/^oom_kill //p' /sys/fs/cgroup/memory.events") || '0';
  const scratch = read('ls -d /tmp/claw-convert-* 2>/dev/null | wc -l');
  const tools = leftTools();
  console.log(
    `peak ${String(peak)} MiB, ${kills} OOM kills, ${scratch} job dirs, ${String(tools.length)} tools left${tools.length > 0 ? ` (${tools.join(' ')})` : ''}`,
  );
  return kills === '0' && scratch === '0' && tools.length === 0;
}

/** Other programs than the worker's look at the outputs, in a container of their own. */
function inspect() {
  if (!existsSync(path.join(here, 'cases', `${family}.inspect.mjs`))) return 0;
  return docker(
    [
      ...['run', '--rm', '--name', `${name}-inspect`, ...mount(here, '/qa', 'ro')],
      ...mount(out, '/out', 'ro'),
      ...[`node:${nodeVersion}-bookworm-slim`, 'node', '/qa/worker-inspect.mjs', family],
    ],
    { stdio: 'inherit' },
  ).status;
}

let ok = false;
try {
  start();
  const passed = cases() === 0;
  const clean = aftermath();
  ok = passed && clean;
  // A filtered run has only some of the outputs.
  if (values.only === '') ok = inspect() === 0 && ok;
} finally {
  if (!values.keep) docker(['rm', '-f', name]);
}
console.log(`${ok ? 'PASS' : 'FAIL'} ${family}; outputs in ${out}`);
process.exitCode = ok ? 0 : 1;
