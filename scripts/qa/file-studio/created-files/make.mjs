/** Runs inside the maker image: render, verify, write. Also proves that junk never passes. */
import { mkdirSync, writeFileSync } from 'node:fs';

import { cases, refusals } from '/qa/cases/created-files.mjs';

import {
  FileExecutionManager,
  FileGenerationSettings,
  SharedFileOutputVerifier,
} from './renderer.mjs';

const OUT = '/out';
const only = process.env.ONLY ?? '';
const renderer = new FileExecutionManager();
const verifier = new SharedFileOutputVerifier(new FileGenerationSettings());

/** What the job runner does: render, then verify; anything else is a failed job with no file. */
async function deliver({ content, format, prompt, title = null }, change = (bytes) => bytes) {
  let bytes;
  try {
    bytes = change(await renderer.convert(content, format, title));
  } catch (error) {
    return { ok: false, by: 'renderer', code: error.code ?? error.message };
  }
  const input = { buffer: bytes, format, kind: 'DOCUMENT', prompt, provider: 'GEMINI' };
  const verdict = await verifier.verify(input);
  return verdict.ok ? { ok: true, bytes } : { ok: false, by: 'verifier', ...verdict };
}

const problems = [];
const report = (id, message) => problems.push(`${id}: ${message}`);
mkdirSync(`${OUT}/files`, { recursive: true });
const manifest = [];
const wanted = cases.filter((entry) => entry.id.includes(only));

for (const entry of wanted) {
  const started = performance.now();
  const result = await deliver(entry);
  const ms = Math.round(performance.now() - started);
  if (!result.ok) {
    report(entry.id, `refused: ${JSON.stringify(result)}`);
    continue;
  }
  const file = `${entry.id}.${entry.format.toLowerCase()}`;
  writeFileSync(`${OUT}/files/${file}`, result.bytes);
  manifest.push({ ...entry, file, ms, bytes: result.bytes.length });
}
writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest));

let refused = 0;
const accepted = (id, result) => {
  if (result.ok) {
    report(id, `delivered ${JSON.stringify(result.bytes.toString('latin1', 0, 60))}`);
  } else {
    refused += 1;
  }
};
for (const entry of refusals.filter(({ id }) => id.includes(only))) {
  accepted(entry.id, await deliver(entry));
}
// A finished file that lost its end, for every container format. Plain text has no end to lose.
const CUTS = [
  ['half', (bytes) => bytes.subarray(0, Math.floor(bytes.length / 2))],
  ['last-40-bytes', (bytes) => bytes.subarray(0, bytes.length - 40)],
  ['nothing', () => Buffer.alloc(0)],
];
for (const entry of wanted.filter(({ id }) =>
  /^(?:docx|xlsx|pptx|pdf|html)-(?:ar|en)-report$/u.test(id),
)) {
  for (const [name, cut] of CUTS) {
    accepted(`cut-${name}-${entry.id}`, await deliver(entry, cut));
  }
}

console.log(
  `made ${manifest.length} of ${wanted.length} files; refused ${refused} bad answers or cut files`,
);
for (const problem of problems) {
  console.log(`FAIL ${problem}`);
}
process.exit(problems.length === 0 ? 0 : 1);
