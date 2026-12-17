#!/usr/bin/env node
// Deep research catalogue probe. See README.md in this folder and skills/probe-a-platform.md.
import { readFileSync } from 'node:fs';

import { HELP, parseArgs } from './lib/options.mjs';
import { runProbe, validateSites } from './lib/runner.mjs';

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help || !options.sites || !options.out) {
    process.stdout.write(HELP);
    process.exitCode = options.help ? 0 : 2;
    return;
  }
  const sites = validateSites(JSON.parse(readFileSync(options.sites, 'utf8')));
  const stopSignal = { stopped: false };
  process.on('SIGINT', () => {
    stopSignal.stopped = true;
    process.stderr.write(
      'stopping after the sites in flight; run the same command again to resume\n',
    );
  });
  const result = await runProbe({
    sites,
    options,
    outDir: options.out,
    label: options.label ?? 'probe',
    log: (line) => process.stderr.write(`${line}\n`),
    stopSignal,
  });
  process.stdout.write(
    `${result.finished} sites probed, ${result.remaining} left, ${result.requests} requests, ${(result.wallMs / 1000).toFixed(1)} s. Summary: ${options.out}/summary.md\n`,
  );
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});
