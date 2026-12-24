import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

const BACKEND_SERVICES = [
  'auth-service',
  'chat-service',
  'connector-service',
  'routing-service',
  'memory-service',
  'file-service',
  'audit-service',
  'ollama-service',
  'client-logs-service',
  'server-logs-service',
  'health-service',
  'image-service',
  'workspace-service',
  'agent-service',
  'research-service',
  'payment-service',
  'llamacpp-service',
  'file-generation-service',
  'thread-generation-service',
  'threads-service',
  'plugin-service',
  'live-service',
  'incident-service',
  'convert-worker',
];

const POLLING_SETTINGS = [
  'TSC_WATCHFILE: DynamicPriorityPolling',
  'TSC_WATCHDIRECTORY: RecursiveDirectoryUsingDynamicPriorityPolling',
];
const POLLING_ENVIRONMENT_MERGE = '      <<: *development-watch-environment';

function serviceBlock(source, serviceName) {
  const lines = source.split(/\r?\n/u);
  const heading = `  ${serviceName}:`;
  const start = lines.indexOf(heading);
  assert.notEqual(start, -1, `missing Compose service ${serviceName}`);

  const followingLines = lines.slice(start + 1);
  const relativeEnd = followingLines.findIndex((line) => /^ {2}\S[^:]*:$/u.test(line));
  const end = relativeEnd === -1 ? lines.length : start + 1 + relativeEnd;
  return lines.slice(start, end).join('\n');
}

test('every development backend service enables cross-platform polling watchers', () => {
  const source = readFileSync(repoPath('docker', 'docker-compose.dev.services.yml'), 'utf8');

  for (const setting of POLLING_SETTINGS) {
    assert.match(source, new RegExp(`^ {2}${setting}$`, 'mu'));
  }
  for (const serviceName of BACKEND_SERVICES) {
    const block = serviceBlock(source, serviceName);
    assert.ok(
      block.split('\n').includes(POLLING_ENVIRONMENT_MERGE),
      `${serviceName} does not inherit the development watcher environment`,
    );

    const manifest = JSON.parse(
      readFileSync(repoPath('apps', `claw-${serviceName}`, 'package.json'), 'utf8'),
    );
    // Without an interval nodemon polls every file each 100 ms; across all services that
    // saturates Docker Desktop's file share and the dev frontend's compile times out.
    assert.match(
      manifest.scripts.dev,
      /nodemon --legacy-watch --polling-interval 2000 --watch src/u,
    );
    // The full shape of the script is dev-server-single-process.test.mjs.
    assert.match(manifest.scripts.dev, / \.\.\/\.\.\/tools\/dev\/serve-dev\.mjs$/u);
    assert.ok(
      block
        .split(/\r?\n/u)
        .includes(
          `      - ../apps/claw-${serviceName}/package.json:/app/apps/claw-${serviceName}/package.json:ro`,
        ),
      `${serviceName} does not bind-mount its development script`,
    );
  }
});

test('production services do not enable development polling watchers', () => {
  const source = readFileSync(repoPath('docker', 'docker-compose.prod.services.yml'), 'utf8');

  for (const setting of POLLING_SETTINGS) {
    assert.doesNotMatch(source, new RegExp(setting, 'u'));
  }
});

test('development frontend uses polling with source and public bind mounts', () => {
  const source = readFileSync(repoPath('docker', 'docker-compose.dev.services.yml'), 'utf8');
  const block = serviceBlock(source, 'frontend');

  assert.match(block, /^ {6}context: \.\.$/mu);
  assert.match(block, /^ {6}dockerfile: apps\/claw-frontend\/Dockerfile\.dev$/mu);
  assert.match(block, /^ {6}WATCHPACK_POLLING: 'true'$/mu);
  assert.match(block, /^ {6}CHOKIDAR_USEPOLLING: 'true'$/mu);
  assert.match(block, /^ {6}- \.\.\/apps\/claw-frontend\/src:\/app\/apps\/claw-frontend\/src$/mu);
  assert.match(
    block,
    /^ {6}- \.\.\/apps\/claw-frontend\/public:\/app\/apps\/claw-frontend\/public$/mu,
  );
});

test('development frontend installs its local workspace dependency from the build context', () => {
  const source = readFileSync(repoPath('apps', 'claw-frontend', 'Dockerfile.dev'), 'utf8');
  const installIndex = source.indexOf('RUN npm install --ignore-scripts --legacy-peer-deps');

  assert.notEqual(installIndex, -1, 'frontend development image must install dependencies');
  for (const requiredCopy of [
    'COPY package.json ./package.json',
    'COPY packages/ ./packages/',
    'COPY apps/claw-frontend/ ./apps/claw-frontend/',
  ]) {
    const copyIndex = source.indexOf(requiredCopy);
    assert.notEqual(copyIndex, -1, `missing workspace build input: ${requiredCopy}`);
    assert.ok(copyIndex < installIndex, `${requiredCopy} must run before npm install`);
  }
  // shared-types imports from shared-constants (router-trace.types.ts), so a
  // fresh checkout with no pre-existing dist/ must build shared-constants
  // first or this step fails with TS2307. Locks in the fix for a real CI
  // outage: every job failed identically because this Dockerfile (and the
  // CI/Lighthouse workflow build steps, and every other service's
  // Dockerfile.dev/Dockerfile) built shared-types before shared-constants.
  const constantsIndex = source.indexOf('RUN cd packages/shared-constants && npm run build');
  const typesIndex = source.indexOf('RUN cd packages/shared-types && npm run build');
  assert.notEqual(
    constantsIndex,
    -1,
    'frontend development image must build @claw/shared-constants',
  );
  assert.notEqual(typesIndex, -1, 'frontend development image must build @claw/shared-types');
  assert.ok(
    constantsIndex < typesIndex,
    'shared-constants must build before shared-types, which imports from it',
  );

  const frontendWorkdirIndex = source.indexOf('WORKDIR /app/apps/claw-frontend');
  assert.ok(installIndex < frontendWorkdirIndex, 'enter the frontend workspace after installation');
  assert.doesNotMatch(source, /ln -s/u, 'Turbopack rejects dependencies linked outside its root');
});

test('research development image compiles shared entitlements before startup', () => {
  const developmentSource = readFileSync(
    repoPath('apps', 'claw-research-service', 'Dockerfile.dev'),
    'utf8',
  );
  const productionSource = readFileSync(
    repoPath('apps', 'claw-research-service', 'Dockerfile'),
    'utf8',
  );

  assert.match(developmentSource, /^RUN cd packages\/shared-entitlements && npm run build$/mu);
  assert.match(productionSource, /cd \/app\/packages\/shared-entitlements && npm run build/u);
});
