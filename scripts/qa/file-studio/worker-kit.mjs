/** Runs inside the worker container (see run-worker-cases.mjs) and gives a case file its tools. */
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** Packages resolve as they do for the worker itself. */
const load = createRequire('/app/dist/main.js');
const { prepareJob, sendJob } = await import(
  pathToFileURL(load.resolve('@claw/shared-convert')).href
);
const baseUrl = process.env.CONVERT_WORKER_URL ?? 'http://127.0.0.1:4023';
const root = await mkdtemp(path.join(tmpdir(), 'cases-'));
const [family, only = ''] = process.argv.slice(2);
const results = [];
const manifest = [];
let made = 0;
let current = '';

export function check(condition, message) {
  if (!condition) throw new Error(message);
}

const tool = (name, args, options = {}) =>
  execFileSync(name, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 2 ** 28, ...options });
const toolText = (name, args) => tool(name, args).toString('utf8');
const endingOf = (name) => (name.endsWith('.tar.gz') ? 'tar.gz' : name.split('.').at(-1));

/** A place for a source file. `format` is what the caller claims it is. */
function place(name, format = endingOf(name)) {
  made += 1;
  return {
    path: path.join(root, `${String(made)}-${name.replaceAll(/[^\w.-]/gu, '_')}`),
    format,
    name,
  };
}

async function file(name, content, format) {
  const source = place(name, format);
  await writeFile(source.path, content);
  return source;
}

function madeBy(program, name, argsFor, format) {
  const source = place(name, format);
  tool(program, argsFor(source.path));
  return source;
}
const ffmpeg = (name, args, format) =>
  madeBy('ffmpeg', name, (target) => ['-v', 'error', '-y', ...args, target], format);

/**
 * One job through the real client. `settings` holds admin values by full key. Returns the reply
 * header and the output files; a refusal is returned too (`reply.ok === false`). `limits` and `queue`
 * change the header after the host's own checks, to see that the worker checks as well.
 */
async function send(engine, inputs, outputFormat, ops = [], options = {}) {
  const { settings = {}, limits = {}, queue = {}, signal, ...extra } = options;
  const source = {
    get: (definition) =>
      definition.key in settings ? settings[definition.key] : definition.default,
  };
  const sized = await Promise.all(
    inputs.map(async ({ path: at, format, name }) => ({
      format,
      name,
      bytes: (await stat(at)).size,
    })),
  );
  const request = { engine, inputs: sized, outputFormat, ops, ...extra };
  const prepared = prepareJob(request, source);
  if (!prepared.ok) return { ...prepared, by: 'host', files: [] };
  const outputDir = await mkdtemp(path.join(root, 'out-'));
  const reply = await sendJob({
    baseUrl,
    header: {
      ...prepared.header,
      limits: { ...prepared.header.limits, ...limits },
      queue: { ...prepared.header.queue, ...queue },
    },
    inputPaths: inputs.map((input) => input.path),
    outputDir,
    ...(signal && { signal }),
  });
  const files = reply.files.map((at, index) => ({
    path: at,
    ...reply.header.outputs[index],
    name: reply.header.outputs[index].suggestedName ?? path.basename(at),
  }));
  return { ...reply.header, by: 'worker', files };
}

/** A job that must work. Every output is copied to /out for the second look. */
async function job(...args) {
  const reply = await send(...args);
  check(reply.ok, `refused: ${JSON.stringify(reply)}`);
  for (const [index, output] of reply.files.entries()) {
    const kept = `${String(manifest.length).padStart(3, '0')}.${output.format}`;
    await copyFile(output.path, path.join('/out', kept));
    manifest.push({ file: kept, case: current, index, format: output.format, bytes: output.bytes });
  }
  return reply;
}

/** Says something about the last job's output that worker-inspect.mjs must confirm. */
function expects(facts, index = -1) {
  Object.assign(manifest.at(index), facts);
}

async function step(name, run) {
  if (!name.includes(only)) return null;
  current = name;
  const started = Date.now();
  try {
    const value = await run();
    results.push(true);
    console.log(`ok    ${name} (${String(Date.now() - started)} ms)`);
    return value;
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

/** A job that must be refused with this code, and with these numbers when given. */
async function refuses(name, errorCode, run, params = {}) {
  await step(name, async () => {
    const reply = await run();
    const right =
      !reply.ok &&
      reply.errorCode === errorCode &&
      Object.entries(params).every(([key, value]) => reply.errorParams?.[key] === value);
    check(right, `wanted ${errorCode} ${JSON.stringify(params)}, got ${JSON.stringify(reply)}`);
  });
}

const { run } = await import(`./cases/${family}.mjs`);
await run({
  root,
  load,
  check,
  tool,
  toolText,
  place,
  file,
  madeBy,
  ffmpeg,
  send,
  job,
  expects,
  step,
  refuses,
  bytesOf: (source) => readFile(source.path),
  textOf: (source) => readFile(source.path, 'utf8'),
});
await writeFile('/out/manifest.json', JSON.stringify(manifest, null, 2));
await rm(root, { recursive: true, force: true });
const failed = results.filter((ok) => !ok).length;
console.log(`${String(results.length - failed)} passed, ${String(failed)} failed`);
process.exitCode = failed === 0 && results.length > 0 ? 0 : 1;
