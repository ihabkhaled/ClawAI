// Golden-set loading and validation (cases/<category>.json).
import fs from 'node:fs';
import path from 'node:path';

const SOURCE_TYPES = new Set(['news', 'official', 'academic', 'video', 'social', 'docs', 'forum']);
const RESEARCH_VALUES = new Set(['yes', 'no', 'either']);
const CASE_ID = /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)?-[a-z-]+-\d{2,}$/;
const CASE_TEXT_MAX = 4000;

function validateExpect(e, where) {
  if (e === null || typeof e !== 'object') return [`${where}: expect missing`];
  const errs = [];
  if (!RESEARCH_VALUES.has(e.research))
    errs.push(`${where}: expect.research must be yes|no|either`);
  for (const k of ['minDepth', 'maxDepth']) {
    if (e[k] !== undefined && !(Number.isInteger(e[k]) && e[k] >= 0 && e[k] <= 5))
      errs.push(`${where}: expect.${k} must be an integer 0-5`);
  }
  if (e.minDepth !== undefined && e.maxDepth !== undefined && e.minDepth > e.maxDepth)
    errs.push(`${where}: minDepth > maxDepth`);
  if (
    e.sourceTypes !== undefined &&
    (!Array.isArray(e.sourceTypes) || e.sourceTypes.some((s) => !SOURCE_TYPES.has(s)))
  )
    errs.push(`${where}: bad sourceTypes`);
  if (
    e.mustMention !== undefined &&
    (!Array.isArray(e.mustMention) ||
      e.mustMention.some((s) => typeof s !== 'string' || s.length === 0))
  )
    errs.push(`${where}: bad mustMention`);
  if (e.research === 'no' && e.minDepth !== undefined && e.minDepth > 0)
    errs.push(`${where}: research=no with minDepth>0`);
  return errs;
}

export function validateCase(c, file, index) {
  const where = `${file}[${index}]${c && c.id ? ` (${c.id})` : ''}`;
  if (c === null || typeof c !== 'object') return [`${where}: not an object`];
  const errs = [];
  if (typeof c.id !== 'string' || !CASE_ID.test(c.id)) errs.push(`${where}: bad id`);
  if (typeof c.lang !== 'string' || c.lang.length === 0) errs.push(`${where}: lang missing`);
  if (typeof c.category !== 'string' || c.category.length === 0)
    errs.push(`${where}: category missing`);
  if (typeof c.text !== 'string' || c.text.trim().length < 2) errs.push(`${where}: text missing`);
  if (typeof c.text === 'string' && c.text.length > CASE_TEXT_MAX)
    errs.push(`${where}: text too long`);
  errs.push(...validateExpect(c.expect, where));
  if (c.notes !== undefined && typeof c.notes !== 'string')
    errs.push(`${where}: notes must be a string`);
  return errs;
}

export function loadCases(casesDir) {
  if (!fs.existsSync(casesDir)) throw new Error(`cases dir missing: ${casesDir}`);
  const files = fs
    .readdirSync(casesDir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const cases = [];
  const errors = [];
  const seen = new Map();
  for (const file of files) {
    let rows;
    try {
      rows = JSON.parse(fs.readFileSync(path.join(casesDir, file), 'utf8'));
    } catch (error) {
      errors.push(`${file}: invalid JSON (${error.message})`);
      continue;
    }
    if (!Array.isArray(rows)) {
      errors.push(`${file}: top level must be an array`);
      continue;
    }
    rows.forEach((c, i) => {
      errors.push(...validateCase(c, file, i));
      if (c && typeof c.id === 'string') {
        if (seen.has(c.id)) errors.push(`duplicate id ${c.id} (${seen.get(c.id)} and ${file})`);
        else seen.set(c.id, file);
      }
      if (c && c.category && file !== `${c.category}.json`)
        errors.push(`${file}: case ${c.id} has category ${c.category}`);
      cases.push(c);
    });
  }
  return { cases, errors, files };
}

export function tally(cases, key) {
  const m = new Map();
  for (const c of cases) {
    const k = typeof key === 'function' ? key(c) : c[key];
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}
