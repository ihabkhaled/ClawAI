// One run directory: run.json (what was measured) and results.jsonl (one row per
// attempt, appended as each case finishes, so a stopped run can be resumed).
import fs from 'node:fs';
import path from 'node:path';

export function readRows(file) {
  if (!fs.existsSync(file)) return [];
  const rows = [];
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    if (line.trim().length === 0) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // A run killed mid-write leaves one half line; that case simply runs again.
    }
  }
  return rows;
}

export function readRun(dir) {
  const manifestFile = path.join(dir, 'run.json');
  const manifest = fs.existsSync(manifestFile)
    ? JSON.parse(fs.readFileSync(manifestFile, 'utf8'))
    : null;
  const rows = readRows(path.join(dir, 'results.jsonl'));
  if (manifest === null && rows.length === 0) throw new Error(`not a run directory: ${dir}`);
  return { manifest, rows };
}

export function writeManifest(dir, manifest) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'run.json'), JSON.stringify(manifest, null, 2));
}

export function appendRow(dir, row) {
  fs.mkdirSync(dir, { recursive: true });
  fs.appendFileSync(path.join(dir, 'results.jsonl'), `${JSON.stringify(row)}\n`);
}

/**
 * Case ids a resumed run must still do: never answered, or ended in an error.
 * With a judge, a scored row whose judge failed needs only the judge again.
 */
export function pendingWork(caseIds, rows, { judge = false } = {}) {
  const latest = new Map();
  for (const r of rows) latest.set(r.id, r);
  const run = [];
  const rejudge = [];
  for (const id of caseIds) {
    const row = latest.get(id);
    if (row === undefined || row.status !== 'scored') run.push(id);
    else if (judge && row.judge?.valid !== true) rejudge.push(id);
  }
  return { run, rejudge, latest };
}
