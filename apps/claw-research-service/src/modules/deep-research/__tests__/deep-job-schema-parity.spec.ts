/* eslint-disable security/detect-non-literal-fs-filename -- this service's own contract and baseline */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';

/**
 * `contract.prisma` must describe what the baseline migration builds. Where it does not, the next generated
 * migration "repairs" the difference, and a create that leaves a column out writes a stale default.
 */
const PRISMA = join(__dirname, '../../../../prisma');
const read = (path: string): string => readFileSync(path, 'utf8').replaceAll('\r', '');

const contract = read(join(PRISMA, 'contract.prisma'));
const migrations = join(PRISMA, 'migrations', 'app');
const baseline = readdirSync(migrations).find((name) => name.endsWith('_baseline')) ?? '';
const operations = JSON.parse(read(join(migrations, baseline, 'ops.json'))) as Array<{
  execute: Array<{ sql: string }>;
}>;
const statements = operations.flatMap((operation) => operation.execute.map((step) => step.sql));

function contractDefaults(model: string): Record<string, string> {
  const block = new RegExp(`^  model ${model} \\{\\n([\\s\\S]*?)^  \\}`, 'm').exec(contract)?.[1];
  const fields = (block ?? '').matchAll(/^\s+(\w+)\s+\S+\s+@default\((\d+|true|false)\)/gm);
  return Object.fromEntries([...fields].map((match) => [match[1], match[2]]));
}

/** The literal column defaults a fresh database starts with. */
function migratedDefaults(table: string): Record<string, string> {
  const own = statements.filter((statement) =>
    new RegExp(`(CREATE|ALTER) TABLE\\s+(?:"public"\\.)?"${table}"`).test(statement),
  );
  const columns = own.flatMap((statement) => [
    ...statement.matchAll(/"(\w+)" \w+ DEFAULT '?(\d+|true|false)\b/g),
  ]);
  return Object.fromEntries(columns.map((match) => [match[1], match[2]]));
}

describe('research contract against its baseline migration', () => {
  it.each([
    ['ResearchJobConfig', 'research_job_configs'],
    ['ResearchJobPlanLimit', 'research_job_plan_limits'],
  ])('declares the %s defaults the migrations leave in the database', (model, table) => {
    expect(contractDefaults(model)).toEqual(migratedDefaults(table));
  });

  it('matches the first-boot settings, so an admin first save writes the same numbers', () => {
    const settings = new Map(Object.entries(DEEP_JOB_DEFAULT_SETTINGS));
    const declared = Object.entries(contractDefaults('ResearchJobConfig'));
    expect(declared.map(([name]) => name)).toContain('maxConcurrentJobs');
    expect(declared.map(([name]) => name)).toContain('platformMonthlyBudgetMicroUsd');
    for (const [name, value] of declared) {
      expect(`${name}=${String(settings.get(name))}`).toBe(`${name}=${value}`);
    }
  });

  it('declares every hand-written search index, so a generated migration keeps it', () => {
    const made = statements.flatMap((statement) =>
      [...statement.matchAll(/CREATE INDEX "?(\w+)"? ON \S+ USING "?gin"?/gi)].map(
        (match) => match[1] ?? '',
      ),
    );
    expect(made).toContain('research_jobs_search_document_idx');
    expect(made).toContain('research_jobs_title_trgm_idx');
    expect(made).toContain('research_jobs_topic_trgm_idx');
    for (const name of made) {
      expect(contract).toContain(`map: "${name}"`);
    }
  });

  it('declares every generated column as optional, so no create has to write it', () => {
    const generated = statements.flatMap((statement) =>
      [...statement.matchAll(/"(\w+)" \w+ GENERATED ALWAYS AS/g)].map((match) => match[1] ?? ''),
    );
    expect(generated).toContain('searchDocument');
    for (const column of generated) {
      expect(contract).toMatch(new RegExp(`^\\s+${column}\\s+.*\\?\\s*$`, 'm'));
    }
  });
});
