// The shared Vitest setup cleans globals between spec files. A global that a package installs once, when it
// loads, must survive: the package stays loaded and never installs it again (isolate: false).
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const SETUP = fileURLToPath(new URL('../vitest/isolation-hygiene.setup.mjs', import.meta.url));
const VITEST = join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs');
const root = mkdtempSync(join(tmpdir(), 'hygiene-'));
// Windows can still hold the folder for a moment after the child exits.
after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

const put = (name, text) => writeFileSync(join(root, name), text);

const config = {
  test: {
    globals: true,
    isolate: false,
    fileParallelism: false,
    include: ['*.spec.js'],
    setupFiles: [SETUP],
  },
};
put('vitest.config.mjs', `export default ${JSON.stringify(config)};\n`);

/** Runs the named spec files in one worker, one after the other. */
function runSpecs(...names) {
  return spawnSync(process.execPath, [VITEST, 'run', ...names, '--root', root, '--maxWorkers=1'], {
    cwd: root,
    encoding: 'utf8',
  });
}

test('a package global stays for the next spec file, a spec global does not', () => {
  // Two files, one worker: whichever runs second checks what the first left behind.
  const spec = `
    test('globals left by the file before', () => {
      if (process.__firstDone) {
        expect(globalThis.PRISMA_WASM_PANIC_REGISTRY).toBeDefined();
        expect(globalThis.leakedBySpec).toBeUndefined();
      }
      process.__firstDone = true;
      globalThis.PRISMA_WASM_PANIC_REGISTRY = { set_message: () => undefined };
      globalThis.leakedBySpec = true;
    });
  `;
  put('a.spec.js', spec);
  put('b.spec.js', spec);
  const run = runSpecs('a.spec.js', 'b.spec.js');
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /2 passed/u);
});

test('a timer a spec leaves running stops with its file, a package timer goes on', () => {
  mkdirSync(join(root, 'node_modules', 'ticker'), { recursive: true });
  put('node_modules/ticker/package.json', '{"name":"ticker","main":"index.js"}');
  put(
    'node_modules/ticker/index.js',
    'exports.start = () => setInterval(() => { process.__package = (process.__package ?? 0) + 1; }, 20).unref();',
  );
  const spec = `
    import { promisify } from 'node:util';
    import ticker from 'ticker';
    const wait = promisify(setTimeout);
    test('ticks left by the file before', async () => {
      if (process.__started) {
        const before = { spec: process.__spec, late: process.__late, package: process.__package };
        await wait(300);
        expect(process.__spec).toBe(before.spec);
        expect(process.__late).toBeUndefined();
        expect(process.__package).toBeGreaterThan(before.package);
        return;
      }
      process.__started = true;
      ticker.start();
      setInterval(() => { process.__spec = (process.__spec ?? 0) + 1; }, 20);
      setTimeout(() => { process.__late = true; }, 200);
      await wait(100);
      expect(process.__spec).toBeGreaterThan(0);
    });
  `;
  put('c.spec.js', spec);
  put('d.spec.js', spec);
  const run = runSpecs('c.spec.js', 'd.spec.js');
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /2 passed/u);
});
