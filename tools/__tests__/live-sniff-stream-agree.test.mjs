// live-service sniffs a recording itself and then asks file-service's stream scan about it. Whatever the sniff
// accepts, the stream route's head check must accept too, or the run ends with a refusal. The behaviour is proved
// by the table in file-service's live-sniff-agreement.spec.ts; this fails when live-service learns a container
// family or a box type that has no row in that table (the two workspaces cannot import each other).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { URL } from 'node:url';

// Comment lines are dropped: an apostrophe in one would read as a quoted entry.
const read = (path) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8').replaceAll(/^\s*\/\/.*$/gmu, '');
const quoted = (text) => [...text.matchAll(/'([^']*)'/gu)].map((match) => match[1]);

const types = read('apps/claw-live-service/src/modules/file-scan/types/file-scan.types.ts');
const constants = read(
  'apps/claw-live-service/src/modules/file-scan/constants/file-scan.constants.ts',
);
const table = read(
  'apps/claw-file-service/src/common/utilities/__tests__/live-sniff-agreement.spec.ts',
);

const families = quoted(/type LiveMediaContainer =([^;]+);/u.exec(types)?.[1] ?? '');
const boxes = quoted(/FILE_SCAN_BOX_TYPES[^=]*=\s*\[([^\]]+)\]/u.exec(constants)?.[1] ?? '');
const soundOnly = quoted(/AUDIO_ONLY_CONTAINERS[^=]*=\s*\[([^\]]+)\]/u.exec(constants)?.[1] ?? '');
const tableBoxes = quoted(/const BOX_TYPES = \[([^\]]+)\]/u.exec(table)?.[1] ?? '');
const rows = [...table.matchAll(/row\('([A-Z0-9_]+)', [^\n]*?, (BOTH|SOUND), /gu)];

test('every container family of the Live sniff has a row in the stream head table', () => {
  assert.ok(families.length >= 10, 'could not read LiveMediaContainer');
  const covered = new Set(rows.map((match) => match[1]));
  assert.deepEqual(
    families.filter((family) => !covered.has(family)),
    [],
  );
});

test('every box type of the Live sniff is in the stream head table', () => {
  assert.ok(boxes.includes('ftyp') && boxes.length >= 11, 'could not read FILE_SCAN_BOX_TYPES');
  assert.deepEqual(
    boxes.filter((box) => box !== 'ftyp' && !tableBoxes.includes(box)),
    [],
  );
});

test('a family is checked as audio only in the table only when Live always declares it audio', () => {
  assert.ok(soundOnly.length > 0, 'could not read AUDIO_ONLY_CONTAINERS');
  for (const [, family, classes] of rows) {
    if (classes === 'SOUND') {
      assert.ok(soundOnly.includes(family), `${family} must be checked in both classes`);
    }
  }
});
