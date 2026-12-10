// The research quality gate. Offline, deterministic, no model and no secret.
//   npx vitest run --config tools/research-benchmark/vitest.config.mjs
import { appendFileSync, readdirSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BREAKS } from './lib/breaks.mjs';
import { measure, reportOf, violationsOf } from './lib/score.mjs';

const readJson = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

const loadCorpus = () =>
  readdirSync(new URL('./corpus/', import.meta.url))
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => readJson(`./corpus/${file}`));

const thresholds = readJson('./thresholds.json');
const broken = process.env.RESEARCH_BENCH_BREAK ?? '';

const corpusWith = (name) => {
  const scenarios = loadCorpus();
  if (name !== '') {
    if (!Object.hasOwn(BREAKS, name)) {
      throw new Error(`RESEARCH_BENCH_BREAK must be one of: ${Object.keys(BREAKS).join(', ')}`);
    }
    BREAKS[name].apply(scenarios);
  }
  return scenarios;
};

describe('research quality benchmark', () => {
  it('meets every threshold', async () => {
    const tally = await measure(corpusWith(broken));
    const report = reportOf(tally, thresholds);
    process.stdout.write(`\n${report}\n\n`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\`\`\`\n${report}\n\`\`\`\n`);
    }

    expect(violationsOf(tally, thresholds).map((v) => `${v.metric}: ${v.reason}`)).toEqual([]);
  });

  it('gives the same numbers twice', async () => {
    expect(await measure(loadCorpus())).toEqual(await measure(loadCorpus()));
  });

  it.each(Object.entries(BREAKS))('turns red when %s input is broken', async (name, { metric }) => {
    const red = violationsOf(await measure(corpusWith(name)), thresholds).map((v) => v.metric);

    expect(red).toContain(metric);
  });

  it('turns red when the corpus is emptied', async () => {
    const red = violationsOf(await measure([]), thresholds).map((v) => v.metric);

    expect(red).toEqual(expect.arrayContaining(Object.keys(thresholds)));
  });
});
