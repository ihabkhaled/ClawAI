// Runs the file cases against a classifier. See README.md.
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { loadCases, readJsonLines } from './load.mjs';
import { validateSet } from './schema.mjs';
import { formatReport, gateFailures, scoreCases } from './score.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const BUILT_IN = new Set(['never-file', 'routing-fallback']);
const EXIT_GATE = 1;
const EXIT_USAGE = 2;

/** What a classifier may see: never the expected values. */
export function caseInput(row) {
  const { id, lang, request, inputKind, inputFormats, fixture } = row;
  return { id, lang, request, inputKind, inputFormats, fixture };
}

/** An adapter module exports `load()` returning a classify function, or `classify` itself. */
export async function loadAdapter(name) {
  const file = BUILT_IN.has(name) ? path.join(here, 'adapters', `${name}.mjs`) : path.resolve(name);
  const module = await import(pathToFileURL(file).href);
  const classify = module.load ? await module.load() : module.classify;
  if (typeof classify !== 'function') throw new Error(`${name} exports no classifier`);
  return classify;
}

/** One case at a time; a classifier that throws leaves its case unanswered. */
export async function predict(rows, classify) {
  const predictions = new Map();
  for (const row of rows) {
    try {
      predictions.set(row.id, await classify(caseInput(row)));
    } catch (error) {
      process.stderr.write(`${row.id}: ${error.message}\n`);
    }
  }
  return predictions;
}

export async function main(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      adapter: { type: 'string', default: 'routing-fallback' },
      predictions: { type: 'string' },
      cases: { type: 'string', default: path.join(here, 'cases') },
      lang: { type: 'string' },
      gate: { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      validate: { type: 'boolean', default: false },
    },
  });
  const all = loadCases(path.resolve(values.cases));
  const problems = validateSet(all);
  if (problems.length > 0 || all.length === 0) {
    process.stderr.write(`${problems.join('\n') || 'no cases found'}\n`);
    return EXIT_USAGE;
  }
  if (values.validate) {
    process.stdout.write(`${all.length} cases valid\n`);
    return 0;
  }
  const rows = all.filter((row) => !values.lang || row.lang.split('-')[0] === values.lang);
  const predictions = values.predictions
    ? new Map(readJsonLines(values.predictions).map(({ row }) => [row.id, row]))
    : await predict(rows, await loadAdapter(values.adapter));
  const report = scoreCases(rows, predictions);
  const source = values.predictions
    ? `predictions ${values.predictions}`
    : `adapter ${values.adapter}`;
  process.stdout.write(
    values.json ? `${JSON.stringify(report)}\n` : `${source}\n\n${formatReport(report)}\n`,
  );
  const failures = values.gate ? gateFailures(report) : [];
  for (const failure of failures) process.stderr.write(`GATE: ${failure}\n`);
  return failures.length > 0 ? EXIT_GATE : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = EXIT_USAGE;
  }
}
