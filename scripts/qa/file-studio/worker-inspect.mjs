/** Second look at the outputs with programs the worker does not have (see run-worker-cases.mjs). */
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const [family] = process.argv.slice(2);
const { packages, run } = await import(`./cases/${family}.inspect.mjs`);
const quiet = { stdio: ['ignore', 'ignore', 'inherit'] };
execFileSync('apt-get', ['update', '-qq'], quiet);
execFileSync('apt-get', ['install', '-y', '-qq', '--no-install-recommends', ...packages], quiet);

const outputs = JSON.parse(readFileSync('/out/manifest.json', 'utf8'));
let failed = 0;
for (const output of outputs) {
  const problem = await run(output, `/out/${output.file}`, (name, args) => {
    const done = spawnSync(name, args, { maxBuffer: 2 ** 28 });
    if (done.status !== 0) throw new Error(`${name}: ${String(done.stderr).slice(0, 300)}`);
    return done;
  }).then(
    () => null,
    (error) => error.message,
  );
  if (problem !== null) {
    failed += 1;
    console.log(`FAIL  second look: ${output.case} (${output.file}): ${problem}`);
  }
}
console.log(
  `second look: ${String(outputs.length - failed)} of ${String(outputs.length)} outputs right`,
);
process.exitCode = failed === 0 ? 0 : 1;
