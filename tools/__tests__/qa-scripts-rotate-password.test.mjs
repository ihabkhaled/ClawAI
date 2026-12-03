import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// ADR-265: an account made by an administrator (POST /users) is refused with 403 until it changes its
// password. A QA script that signs in with such an account and skips the change breaks, and an
// authorization suite is worse than broken: every "refused" check passes for the wrong reason.
const root = path.resolve(import.meta.dirname, '..', '..');
const FOLDERS = ['scripts', 'qa', 'apps/claw-frontend/tests/e2e'];
// Makes the account and never signs in with it: it only passes the id to a service-token route.
const NEVER_SIGNS_IN = new Set(['scripts/qa/live-enhance-billing.mjs']);
const CREATES_USER = /['"]POST['"],\s*['"]\/users['"]|\bapi POST \/users[ \t]/u;

function scripts(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) {
      return ['node_modules', 'results'].includes(entry.name) ? [] : scripts(file);
    }
    return /\.(?:mjs|cjs|js|ts|sh)$/u.test(entry.name) ? [file] : [];
  });
}

const creators = FOLDERS.flatMap(scripts).filter((file) =>
  CREATES_USER.test(fs.readFileSync(path.join(root, file), 'utf8')),
);

test('the scan finds the scripts that make accounts', () => {
  for (const file of ['scripts/qa-lab/client.mjs', 'qa/test-multimodal.sh']) {
    assert.ok(creators.includes(file), file);
  }
});

test('every script that signs in with an administrator-made account changes its password', () => {
  const stuck = creators.filter(
    (file) =>
      !NEVER_SIGNS_IN.has(file) &&
      !fs.readFileSync(path.join(root, file), 'utf8').includes('/users/me/password'),
  );
  assert.deepEqual(stuck, []);
});
