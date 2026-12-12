// The scoped QA evidence record slice:land creates when a slice has none (rules/60).
// The checker (tools/qa/evidence-lib.mjs) accepts NOT_RUN with a reason of 10+ characters, but a
// record with any NOT_RUN or FAIL lane must say `Verdict: PARTIAL`; only a record with every lane
// PASS or NOT_APPLICABLE may say DONE. This module therefore derives the verdict from the lanes.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { LANES, STATUSES, validateRecord } from '../../qa/evidence-lib.mjs';

export const QA_DIR = 'docs/qa-evidence';

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-|-$/gu, '');
}

/** Repo-relative path of an existing record for the slice, or null. */
export function findRecord(cwd, slug) {
  const dir = join(cwd, QA_DIR);
  if (!existsSync(dir)) return null;
  const pattern = new RegExp(
    `^\\d{4}-\\d{2}-\\d{2}-${slug.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}\\.md$`,
    'u',
  );
  const hit = readdirSync(dir)
    .filter((f) => pattern.test(f))
    .sort()
    .pop();
  return hit ? `${QA_DIR}/${hit}` : null;
}

const oneLine = (text) => String(text).replace(/\s+/gu, ' ').replace(/\|/gu, '/').trim();

/**
 * Render the record. `lanes` maps a lane id to { status, detail } for lanes the slice did walk;
 * every other lane is NOT_RUN with a reason naming what the slice changed.
 */
export function renderRecord({
  slug,
  summary,
  lanes = {},
  date,
  commits = '(fill in after committing)',
}) {
  const what = oneLine(summary);
  const rows = LANES.map(([id, name]) => {
    const given = lanes[id];
    if (given !== undefined) {
      if (!STATUSES.includes(given.status)) {
        throw new Error(
          `${id}: status "${String(given.status)}" is not one of ${STATUSES.join(', ')}`,
        );
      }
      return `| ${id} | ${name} | ${given.status} | ${oneLine(given.detail)} |`;
    }
    const reason = `slice changed ${what}; this lane was not walked by slice:land, the lead runs it before release`;
    return `| ${id} | ${name} | NOT_RUN | ${reason} |`;
  });
  const open = LANES.some(([id]) => {
    const status = lanes[id]?.status ?? 'NOT_RUN';
    return status === 'NOT_RUN' || status === 'FAIL';
  });
  return `# QA evidence - ${slug}

Batch: slice ${slug}
Date: ${date}
Commits: ${commits}
Verdict: ${open ? 'PARTIAL' : 'DONE'}

Scoped record created by slice:land for the slice \`${slug}\`. Every lane is filled in. PASS carries
the command and its real output; NOT_RUN names what the slice changed and why the lane was not walked.

| Lane | What | Status | Evidence or reason |
| --- | --- | --- | --- |
${rows.join('\n')}

## Findings

(bugs found while testing, what was fixed, what is still open and why)

## Open gaps

${open ? 'Every NOT_RUN or FAIL lane above is open; the lead closes it before release.' : 'None.'}
`;
}

/**
 * Make sure the slice has a valid record. Returns { rel, created, problems }. An existing record
 * is validated and never overwritten; a missing one is generated from `summary` and `lanes`.
 */
export function ensureRecord({
  cwd,
  slug,
  summary,
  lanes,
  today = new Date().toISOString().slice(0, 10),
}) {
  const existing = findRecord(cwd, slug);
  if (existing !== null) {
    const problems = validateRecord(readFileSync(join(cwd, existing), 'utf8'));
    return { rel: existing, created: false, problems };
  }
  if (!summary || oneLine(summary).length < 10) {
    return {
      rel: null,
      created: false,
      problems: [
        'no QA record exists for the slice: pass --summary "<what the slice changed>" (10+ characters) so one can be created',
      ],
    };
  }
  const rel = `${QA_DIR}/${today}-${slug}.md`;
  const text = renderRecord({ slug, summary, lanes, date: today });
  const problems = validateRecord(text);
  if (problems.length === 0) {
    mkdirSync(join(cwd, QA_DIR), { recursive: true });
    writeFileSync(join(cwd, rel), text);
  }
  return { rel, created: problems.length === 0, problems };
}
