import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

// The chat service settles a vendor code run as `codeRuns`, priced by the model's own `codeRunPerUnitMicroUsd`, apart
// from plugin tool turns (`toolCalls`) and web search. The service that takes the money must know both names, or a
// code run would be sent free. The chat service only sends code where the routing row names a code-run rate, so this
// guard fails the build when the settlement side is missing, instead of letting code run unbilled.
const root = path.resolve(import.meta.dirname, '..', '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return ['node_modules', 'dist', 'generated', '__tests__'].includes(entry.name)
        ? []
        : walk(full);
    }
    return entry.name.endsWith('.ts') && !entry.name.endsWith('.spec.ts') ? [full] : [];
  });

test('the shared payg meter sends codeRuns on the finalize call', () => {
  const dir = path.join(root, 'packages', 'shared-entitlements', 'src');
  assert.match(read('packages', 'shared-entitlements', 'src', 'payg-meter.types.ts'), /codeRuns/u);
  assert.match(read('packages', 'shared-entitlements', 'src', 'payg-meter.ts'), /codeRuns/u);
  assert.ok(fs.existsSync(dir));
});

test('auth-service settles codeRuns at the model code-run rate', () => {
  const credit = path.join(root, 'apps', 'claw-auth-service', 'src', 'modules', 'credit');
  const files = walk(credit);
  const readAll = (pattern) => files.filter((file) => pattern.test(fs.readFileSync(file, 'utf8')));
  assert.ok(readAll(/codeRuns/u).length > 0, 'no auth credit file names codeRuns');
  assert.ok(
    readAll(/codeRunPerUnitMicroUsd/u).length > 0,
    'no auth credit file reads codeRunPerUnitMicroUsd',
  );
});

test('routing stores and serves the code-run rate in its own column', () => {
  assert.match(
    read('apps', 'claw-routing-service', 'prisma', 'contract.prisma'),
    /codeRunPerUnitMicroUsd\s+BigInt\?/u,
  );
});
