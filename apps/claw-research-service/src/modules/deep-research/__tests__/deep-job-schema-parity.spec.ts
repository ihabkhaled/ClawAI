/* eslint-disable security/detect-non-literal-fs-filename -- this service's own schema and migrations */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';

/**
 * `schema.prisma` must describe what the migrations built. Where it does not, the next generated
 * migration "repairs" the difference (and PostgreSQL refuses DROP DEFAULT on a generated column),
 * and the Prisma client writes its own stale default on a create that leaves the column out.
 */
const PRISMA = join(__dirname, '../../../../prisma');
const read = (path: string): string => readFileSync(path, 'utf8').replaceAll('\r', '');

const schema = read(join(PRISMA, 'schema.prisma'));
const sql = readdirSync(join(PRISMA, 'migrations'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .map((name) => read(join(PRISMA, 'migrations', name, 'migration.sql')))
  .join('\n')
  .replaceAll(/^\s*--.*$/gm, '');

function schemaDefaults(model: string): Record<string, string> {
  const block = new RegExp(`^model ${model} \\{\\n([\\s\\S]*?)^\\}`, 'm').exec(schema)?.[1] ?? '';
  const fields = block.matchAll(/^\s+(\w+)\s+\S+\s+@default\((\d+|true|false)\)/gm);
  return Object.fromEntries([...fields].map((match) => [match[1], match[2]]));
}

/** The literal column defaults a fresh database ends with, replayed in migration order. */
function migratedDefaults(table: string): Record<string, string> {
  const own = sql
    .split(';')
    .filter((statement) => new RegExp(`(CREATE|ALTER) TABLE\\s+"${table}"`).test(statement));
  const columns = own.flatMap((statement) => [
    ...statement.matchAll(
      /(?:ADD COLUMN\s+(?:IF NOT EXISTS\s+)?|ALTER COLUMN\s+|^\s+)"(\w+)"[^,\n]*?\bDEFAULT\s+(\d+|true|false)\b/gm,
    ),
  ]);
  return Object.fromEntries(columns.map((match) => [match[1], match[2]]));
}

describe('research schema against its migrations', () => {
  it.each([
    ['ResearchJobConfig', 'research_job_configs'],
    ['ResearchJobPlanLimit', 'research_job_plan_limits'],
  ])('declares the %s defaults the migrations leave in the database', (model, table) => {
    expect(schemaDefaults(model)).toEqual(migratedDefaults(table));
  });

  it('matches the first-boot settings, so an admin first save writes the same numbers', () => {
    const settings = new Map(Object.entries(DEEP_JOB_DEFAULT_SETTINGS));
    const declared = Object.entries(schemaDefaults('ResearchJobConfig'));
    expect(declared.map(([name]) => name)).toContain('maxConcurrentJobs');
    expect(declared.map(([name]) => name)).toContain('platformMonthlyBudgetMicroUsd');
    for (const [name, value] of declared) {
      expect(`${name}=${String(settings.get(name))}`).toBe(`${name}=${value}`);
    }
  });

  it('declares every hand-written search index, so a generated migration keeps it', () => {
    const made = [...sql.matchAll(/CREATE INDEX "(\w+)" ON "\w+" USING GIN/g)].map(
      (match) => match[1] ?? '',
    );
    expect(made.length).toBeGreaterThan(0);
    for (const name of made) {
      expect(schema).toContain(`map: "${name}"`);
    }
  });

  it('declares the expression of every generated column, so nothing drops its default', () => {
    const generated = [...sql.matchAll(/"(\w+)" \w+ GENERATED ALWAYS AS/g)].map(
      (match) => match[1] ?? '',
    );
    expect(generated.length).toBeGreaterThan(0);
    for (const column of generated) {
      expect(schema).toMatch(new RegExp(`^\\s+${column}\\s.*@default\\(dbgenerated\\(`, 'm'));
    }
  });
});
