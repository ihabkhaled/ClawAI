import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// rules/22: every workspace with an AppModule has a spec that builds that real module. Production of
// v1.338.0 failed because agent-service could not start (Nest could not resolve a dependency of
// PermissionGuard) while every check was green: no test built the graph. The list of workspaces comes
// from the tree, so a new service is covered the day it appears.
const appsDir = path.resolve(import.meta.dirname, '..', '..', 'apps');

const walk = (dir) =>
  fs.existsSync(dir)
    ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        if (!entry.isDirectory()) return [full];
        return ['node_modules', 'generated', 'dist'].includes(entry.name) ? [] : walk(full);
      })
    : [];

/** True when the spec text compiles the real AppModule, not a mock of it and not only its metadata. */
export const buildsAppModule = (source) =>
  /createTestingModule\(\s*\{\s*imports:\s*\[\s*AppModule\b/u.test(source) &&
  /\.compile\(\)/u.test(source) &&
  /(?:from|import\()\s*['"][^'"]*\/app\.module['"]/u.test(source) &&
  !/vi\.(?:do)?[mM]ock\(\s*['"][^'"]*\/app\.module['"]/u.test(source);

const workspaces = fs
  .readdirSync(appsDir)
  .map((name) => ({ name, files: walk(path.join(appsDir, name, 'src')) }))
  .filter(({ files }) => files.some((file) => path.basename(file) === 'app.module.ts'));

test('every workspace with an AppModule has a spec that builds it', () => {
  assert.ok(workspaces.length > 0, 'no AppModule found: the discovery is broken');
  const missing = workspaces
    .filter(
      ({ files }) =>
        !files.some(
          (file) => file.endsWith('.spec.ts') && buildsAppModule(fs.readFileSync(file, 'utf8')),
        ),
    )
    .map(({ name }) => `apps/${name}`);
  assert.deepEqual(
    missing,
    [],
    'add src/app/__tests__/app-di.spec.ts (skills/add-a-new-service.md)',
  );
});

test('a spec that does not build the graph is not accepted', () => {
  const load = "const { AppModule } = await import('../app.module');\n";
  const build = 'await Test.createTestingModule({ imports: [AppModule] }).compile();';
  assert.equal(buildsAppModule(load + build), true);
  assert.equal(buildsAppModule(`${load}Reflect.getMetadata('imports', AppModule);`), false);
  assert.equal(buildsAppModule(`vi.mock('../app.module', () => ({}));\n${load}${build}`), false);
});
