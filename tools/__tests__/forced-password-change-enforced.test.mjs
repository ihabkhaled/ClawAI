import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// ADR-265: an account that must change its password is refused by EVERY service, not just by the web app.
// The check lives in SessionRevocationGuard (@claw/shared-auth). Three ways to lose it silently, one test
// each: a new service that never registers the guard, an exception filter that drops the typed code, and a
// route that opts out without anybody deciding it should.
const root = path.resolve(import.meta.dirname, '..', '..');
const appsDir = path.join(root, 'apps');
// A git submodule owned by another window; it is not this repository's code.
const SKIPPED_APPS = new Set(['claw-coding-agent', 'claw-frontend']);
// Public readiness only; its one admin-only view checks the claim itself.
const SERVICES_WITHOUT_USER_ROUTES = new Set(['claw-health-service']);
const OPEN_ROUTE_FILES = [
  'apps/claw-auth-service/src/modules/auth/controllers/auth.controller.ts',
  'apps/claw-auth-service/src/modules/users/controllers/users.controller.ts',
];

const apps = fs
  .readdirSync(appsDir)
  .filter((app) => !SKIPPED_APPS.has(app))
  .filter((app) => fs.existsSync(path.join(appsDir, app, 'src', 'app', 'app.module.ts')));

function sources(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (['node_modules', 'dist', 'generated', '__tests__'].includes(entry.name)) return [];
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sources(full);
    return full.endsWith('.ts') ? [full] : [];
  });
}

const read = (file) => fs.readFileSync(file, 'utf8');
const relative = (file) => path.relative(root, file).split(path.sep).join('/');

test('every service that authenticates users registers the guard that enforces it', () => {
  const missing = apps.filter(
    (app) =>
      !SERVICES_WITHOUT_USER_ROUTES.has(app) &&
      !/APP_GUARD,\s*useClass:\s*SessionRevocationGuard/.test(
        read(path.join(appsDir, app, 'src', 'app', 'app.module.ts')),
      ),
  );
  assert.deepEqual(missing, []);
});

test('every global exception filter keeps the PASSWORD_CHANGE_REQUIRED code', () => {
  const dropping = apps
    .map((app) => path.join(appsDir, app, 'src', 'app', 'filters', 'global-exception.filter.ts'))
    .filter((file) => fs.existsSync(file))
    .filter((file) => {
      const source = read(file);
      return !/pickPasswordChangeRefusalCode\(responseObj\)|responseObj\['code'\]/.test(
        source.slice(source.indexOf('instanceof HttpException')),
      );
    })
    .map(relative);
  assert.deepEqual(dropping, []);
});

test('only the password change, sign-out and own-identity routes opt out', () => {
  const optedOut = apps
    .flatMap((app) => sources(path.join(appsDir, app, 'src')))
    .filter((file) => read(file).includes('@AllowDuringPasswordChange()'))
    .map(relative)
    .sort();
  assert.deepEqual(optedOut, OPEN_ROUTE_FILES);
});
