import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// `confidential: true` hides a value from viewers in every list, but keeping it out of the audit line and
// the history reply is each service's own code, and only auth-service does that today. A confidential
// setting anywhere else would look protected and be readable in two places. Teach the service first
// (rules/76), then add it here.
const root = path.resolve(import.meta.dirname, '..', '..');
const HONOURED_BY = ['apps/claw-auth-service/'];
const SKIPPED_DIRS = new Set(['node_modules', 'dist', 'generated', '__tests__', '.next']);
// A git submodule owned by another window; it is not this repository's code.
const SKIPPED_WORKSPACES = new Set(['claw-coding-agent']);
const CONFIDENTIAL = /\bconfidential\s*:\s*true\b/u;

function settingsFiles(folder) {
  return fs.readdirSync(path.join(root, folder), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${folder}/${entry.name}`;
    if (entry.isDirectory()) {
      return SKIPPED_DIRS.has(entry.name) || SKIPPED_WORKSPACES.has(entry.name)
        ? []
        : settingsFiles(rel);
    }
    return entry.name.endsWith('.settings.ts') ? [rel] : [];
  });
}

test('a confidential setting is declared only where its value is also kept out of audit and history', () => {
  const declaring = [...settingsFiles('apps'), ...settingsFiles('packages')].filter((file) =>
    CONFIDENTIAL.test(fs.readFileSync(path.join(root, file), 'utf8')),
  );

  assert.ok(declaring.length > 0, 'the guard found no confidential setting: is its pattern stale?');
  assert.deepEqual(
    declaring.filter((file) => !HONOURED_BY.some((prefix) => file.startsWith(prefix))),
    [],
  );
});
