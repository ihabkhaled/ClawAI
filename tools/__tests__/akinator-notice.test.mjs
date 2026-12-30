import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkAkinatorNotice, instructionFiles } from '../knowledge/akinator-notice.mjs';

test('every instruction file in the repository says Akinator is always on', () => {
  assert.deepEqual(checkAkinatorNotice(), []);
});

test('the list covers routers, agents and workspace files', () => {
  const files = instructionFiles();
  for (const file of [
    'AGENTS.md',
    'CODEX.md',
    '.github/copilot-instructions.md',
    'agents/security-reviewer.md',
    'apps/claw-security-watchdog/CLAUDE.md',
    'apps/claw-security-watchdog/AGENTS.md',
  ]) {
    assert.ok(files.includes(file), file);
  }
});

test('a file without the link, or missing, is reported', () => {
  const read = (rel) =>
    ({ 'a.md': '[rule 65](rules/65-akinator-runs-on-every-change.md)', 'b.md': '# b' })[rel];
  const errors = checkAkinatorNotice(['a.md', 'b.md', 'c.md'], read);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /b\.md/u);
});
