import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import {
  buildEnvironment,
  databaseKeys,
  literalEnvironment,
  needsMongo,
  parseArgs,
  readComposeService,
  redact,
  requiredEnvKeys,
  startErrorLines,
} from '../qa/start-service-image-lib.mjs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const services = read('docker/docker-compose.prod.services.yml');
const databases = read('docker/docker-compose.prod.databases.yml');

test('reads build file, health command and store images from the production compose files', () => {
  const plan = readComposeService(services, databases, 'agent');
  assert.equal(plan.dockerfile, 'apps/claw-agent-service/Dockerfile');
  assert.match(plan.health.join(' '), /localhost:4015\/api\/v1\/health/);
  assert.equal(plan.mountsCerts, true);
  assert.equal(plan.environment.HTTPS_CERT_PATH, '/certs/claw.crt');
  assert.match(plan.images.postgres, /pgvector|postgres/);
  assert.match(plan.images.redis, /^redis:/);
  assert.match(plan.images.rabbitmq, /^rabbitmq:/);
});

test('each service gets its own port and database variable', () => {
  const plan = readComposeService(services, databases, 'threads');
  assert.match(plan.health.join(' '), /:4019\//);
  const config = read('apps/claw-threads-service/src/app/config/app.config.ts');
  assert.deepEqual(databaseKeys(config), ['THREADS_DATABASE_URL']);
  assert.ok(requiredEnvKeys(config).includes('THREAD_GENERATION_SERVICE_URL'));
});

test('a shadow database is never given the throwaway one', () => {
  assert.deepEqual(databaseKeys('X_DATABASE_URL X_SHADOW_DATABASE_URL'), ['X_DATABASE_URL']);
});

test('an unknown service is refused', () => {
  assert.throws(() => readComposeService(services, databases, 'nothing'), /no buildable/);
});

test('defaulted and optional keys are not required, also across lines', () => {
  const source = [
    'const schema = z.object({',
    '  A_SECRET: z.string().min(32),',
    '  B_PORT: z.coerce.number().default(1),',
    '  C_TOKEN: z',
    '    .string()',
    '    .optional(),',
    '  D_KEY: z.string(),',
    '});',
    'const other = z.string().default("x");',
  ].join('\n');
  assert.deepEqual(requiredEnvKeys(source), ['A_SECRET', 'D_KEY']);
});

test('compose variables resolve to their default and never to the .env', () => {
  const env = literalEnvironment({ A: 'api', B: '${B:-7}', C: '${C}', D: '${D:?set it}' });
  assert.deepEqual(env, { A: 'api', B: '7' });
});

test('the environment is built from generated values, and overrides win', () => {
  const hosts = { postgres: 'pg', redis: 'rd', rabbitmq: 'mq', mongo: 'mg' };
  const { env, unknown } = buildEnvironment({
    required: ['AUTH_SERVICE_URL', 'SOMETHING_ODD'],
    databases: ['X_DATABASE_URL', 'Y_MONGODB_URI'],
    literals: { ROLE: 'api' },
    hosts,
    password: 'pw',
    random: (bytes) => 'a'.repeat(bytes * 2),
    overrides: { ROLE: 'worker' },
  });
  assert.equal(env.NODE_ENV, 'production');
  assert.equal(env.ROLE, 'worker');
  assert.match(env.X_DATABASE_URL, /^postgresql:\/\/claw:pw@pg:5432\//);
  assert.match(env.Y_MONGODB_URI, /^mongodb:\/\/claw:pw@mg:27017\//);
  assert.equal(env.ENCRYPTION_KEY.length, 64);
  assert.ok(env.JWT_SECRET.length >= 32);
  assert.deepEqual(unknown, ['SOMETHING_ODD']);
  assert.equal(needsMongo(['Y_MONGODB_URI']), true);
});

test('error lines are picked and secrets are hidden', () => {
  const log = "booting\nERROR Nest can't resolve dependencies of the Guard (?)\nbye";
  assert.deepEqual(startErrorLines(log), [
    "ERROR Nest can't resolve dependencies of the Guard (?)",
  ]);
  assert.deepEqual(startErrorLines('one\ntwo'), ['one', 'two']);
  assert.equal(redact('pw=abc', ['abc']), 'pw=<redacted>');
});

test('arguments', () => {
  const options = parseArgs(['claw-agent-service', '--env', 'A=b=c', '--skip-build']);
  assert.equal(options.service, 'agent-service');
  assert.deepEqual(options.overrides, { A: 'b=c' });
  assert.equal(options.skipBuild, true);
  assert.throws(() => parseArgs([]), /name one service/);
  assert.throws(() => parseArgs(['x', '--publish']), /unknown argument/);
});
