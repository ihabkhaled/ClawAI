#!/usr/bin/env node
/**
 * Makes every file of `../cases/created-files.mjs` with the real builders and the real output
 * verifier of file-generation-service, on the fonts of the production image, then opens each one
 * with programs that share no code with it (LibreOffice, Poppler, python-docx, openpyxl,
 * python-pptx, lxml, Chromium) and draws its pages.
 *
 *   docker build --target maker  -t qa-created-files:maker  --build-arg NODE_VERSION=$(cat .nvmrc) --build-arg TYPST=<v> --build-arg PDFJS=<v> scripts/qa/file-studio/created-files
 *   docker build --target reader -t qa-created-files:reader scripts/qa/file-studio/created-files
 *   node scripts/qa/file-studio/created-files/run.mjs [--only <text>] [--out <dir>]
 *
 * <v> are the versions in package-lock.json (typst-ts-node-compiler, and the pdfjs-dist of
 * packages/shared-output-verify). Nothing is built in the repo: the TypeScript sources are bundled
 * into <out>/renderer.mjs. Exit 1 when a case fails.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { rolldown } from 'rolldown';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../../..');
const { values } = parseArgs({
  options: { only: { type: 'string', default: '' }, out: { type: 'string' } },
});
const out = path.resolve(values.out ?? mkdtempSync(path.join(tmpdir(), 'created-files-')));

const SERVICE = path.join(root, 'apps/claw-file-generation-service/src');
const ENTRY = 'claw-created-files-entry';
const ENTRY_CODE = `
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
Logger.overrideLogger(false);
export { FileExecutionManager } from '${SERVICE.replaceAll('\\', '/')}/modules/file-generation/managers/file-execution.manager';
export { SharedFileOutputVerifier } from '${SERVICE.replaceAll('\\', '/')}/modules/file-generation/services/file-output.verifier';
export { FileGenerationSettings } from '${SERVICE.replaceAll('\\', '/')}/modules/file-generation/services/file-generation-settings';
`;

/** Current sources of the service and its shared packages; only the two engines stay outside. */
async function bundle() {
  const shared = ['shared-output-verify', 'shared-settings', 'shared-types'];
  const build = await rolldown({
    input: ENTRY,
    platform: 'node',
    logLevel: 'silent',
    external: [
      /^@myriaddreamin\//u,
      /^pdfjs-dist/u,
      /^@nestjs\/(?:microservices|websockets|platform-)/u,
      'class-validator',
      'class-transformer',
    ],
    transform: { decorator: { legacy: true, emitDecoratorMetadata: false } },
    resolve: {
      alias: {
        '@common': path.join(SERVICE, 'common'),
        ...Object.fromEntries(
          shared.map((name) => [
            `@claw/${name}`,
            path.join(root, 'packages', name, 'src/index.ts'),
          ]),
        ),
      },
    },
    plugins: [
      {
        name: 'entry',
        resolveId: (id) => (id === ENTRY ? path.join(SERVICE, `${ENTRY}.ts`) : null),
        load: (id) => (id.includes(ENTRY) ? { code: ENTRY_CODE, moduleType: 'ts' } : null),
      },
    ],
  });
  await build.write({ file: path.join(out, 'renderer.mjs'), format: 'esm', codeSplitting: false });
  await build.close();
  // A PDF is typeset in its own process (the render child), which the service finds beside itself.
  const child = await rolldown({
    input: path.join(SERVICE, 'modules/visuals/render/render-child.ts'),
    platform: 'node',
    logLevel: 'silent',
    external: [/^@myriaddreamin\//u, /^@resvg\//u],
  });
  await child.write({
    file: path.join(out, 'render-child.js'),
    format: 'cjs',
    codeSplitting: false,
  });
  await child.close();
}

function container(image, command) {
  const { status } = spawnSync(
    'docker',
    [
      ...['run', '--rm', '--network', 'none', '--memory', '3g', '--cpus', '3'],
      ...['-v', `${path.dirname(here)}:/qa:ro`, '-v', `${out}:/out`],
      ...['-e', `ONLY=${values.only}`, `qa-created-files:${image}`, ...command],
    ],
    { stdio: 'inherit', windowsHide: true },
  );
  return status ?? 1;
}

mkdirSync(out, { recursive: true });
rmSync(path.join(out, 'files'), { recursive: true, force: true });
await bundle();
const made = container('maker', [
  'sh',
  '-c',
  'cp /out/renderer.mjs /out/render-child.js /maker/ && cp /qa/created-files/make.mjs /maker/ && node /maker/make.mjs',
]);
const read = container('reader', ['python', '/qa/created-files/read.py']);
console.log(`files, pages and reports: ${out}`);
process.exit(made === 0 && read === 0 ? 0 : 1);
