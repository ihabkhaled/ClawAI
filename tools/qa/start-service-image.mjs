#!/usr/bin/env node
// Start one service's production image against throwaway data stores (rules/44).
//   node tools/qa/start-service-image.mjs <service> [--context <dir>] [--skip-build]
//        [--env NAME=VALUE]... [--timeout <seconds>]
// Exit 0 = PASS, 1 = the service did not start, 2 = the check itself could not run.
// No host port is published, no .env is read, and only what this run created is removed.
import { execFile, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  buildEnvironment,
  databaseKeys,
  needsMongo,
  parseArgs,
  readComposeService,
  redact,
  requiredEnvKeys,
  startErrorLines,
} from './start-service-image-lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = promisify(execFile);
const LABEL = 'claw.start-check';
const PROBE_INTERVAL_MS = 2000;
// RabbitMQ took longer than two minutes on a machine that was building other images.
const INFRA_TIMEOUT_SECONDS = 300;

const read = (...parts) => readFileSync(join(root, ...parts), 'utf8');
const random = (bytes) => randomBytes(bytes).toString('hex');

async function docker(args, env = {}) {
  const options = {
    env: { ...process.env, ...env },
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  };
  const { stdout, stderr } = await run('docker', args, options);
  return `${stdout}${stderr}`;
}

function build(plan, context, image) {
  const nodeVersion = read('.nvmrc').trim();
  const args = ['build', '--build-arg', `NODE_VERSION=${nodeVersion}`, '-t', image];
  args.push('-f', join(context, plan.dockerfile), context);
  return new Promise((done, fail) => {
    const child = spawn('docker', args, { stdio: 'inherit', windowsHide: true });
    child.on('error', fail);
    child.on('close', (code) =>
      code === 0 ? done() : fail(new Error(`image build failed (${code})`)),
    );
  });
}

/** Text of the service's env schema, plus its Prisma config, from the build context. */
function serviceSources(context, dockerfile) {
  const serviceDir = join(context, dirname(dockerfile));
  const configDir = join(serviceDir, 'src', 'app', 'config');
  const config = existsSync(configDir)
    ? readdirSync(configDir)
        .filter((name) => name.endsWith('.ts'))
        .map((name) => readFileSync(join(configDir, name), 'utf8'))
        .join('\n')
    : '';
  const prisma = join(serviceDir, 'prisma7.config.ts');
  return { config, all: `${config}\n${existsSync(prisma) ? readFileSync(prisma, 'utf8') : ''}` };
}

/** `-e NAME` only: the values travel in the child's environment, never on a command line. */
function envFlags(env) {
  return Object.keys(env).flatMap((key) => ['-e', key]);
}

async function start(owned, id, role, image, env = {}, extra = []) {
  const name = `${id}-${role}`;
  owned.containers.push(name);
  const args = ['run', '-d', '--name', name, '--label', `${LABEL}=${id}`, '--network', id];
  await docker([...args, ...extra, ...envFlags(env), image], env);
  return name;
}

async function waitFor(container, command, seconds) {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const state = await docker(['inspect', '-f', '{{.State.Running}}', container]);
    if (state.trim() !== 'true') return false;
    try {
      await docker(['exec', container, ...command]);
      return true;
    } catch {
      await sleep(PROBE_INTERVAL_MS);
    }
  }
  return false;
}

async function startStores(owned, id, images, password, withMongo) {
  const postgresEnv = {
    POSTGRES_USER: 'claw',
    POSTGRES_PASSWORD: password,
    POSTGRES_DB: 'startcheck',
  };
  const rabbitEnv = { RABBITMQ_DEFAULT_USER: 'claw', RABBITMQ_DEFAULT_PASS: password };
  const stores = [
    ['postgres', postgresEnv, ['pg_isready', '-h', '127.0.0.1', '-U', 'claw', '-d', 'startcheck']],
    ['redis', {}, ['redis-cli', 'ping']],
    // A port probe, not rabbitmq-diagnostics: run as root before the broker, it breaks the cookie.
    ['rabbitmq', rabbitEnv, ['nc', '-z', '127.0.0.1', '5672']],
  ];
  if (withMongo) {
    const mongoEnv = { MONGO_INITDB_ROOT_USERNAME: 'claw', MONGO_INITDB_ROOT_PASSWORD: password };
    stores.push(['mongo', mongoEnv, ['mongosh', '--quiet', '--eval', 'db.adminCommand("ping")']]);
  }
  // allSettled: cleanup must not run while a sibling `docker run` is still creating its container.
  const results = await Promise.allSettled(
    stores.map(async ([role, env, probe]) => {
      const name = await start(owned, id, role, images[role], env);
      if (!(await waitFor(name, probe, INFRA_TIMEOUT_SECONDS))) {
        const log = startErrorLines(await docker(['logs', '--tail', '40', name]), 8);
        throw new Error(`throwaway ${role} did not become ready\n${log.join('\n')}`);
      }
    }),
  );
  const failed = results.find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
}

async function cleanUp(owned) {
  for (const name of owned.containers.splice(0)) {
    await docker(['rm', '-f', '-v', name]).catch(() => undefined);
  }
  for (const network of owned.networks.splice(0)) {
    await docker(['network', 'rm', network]).catch((error) => console.error(error.message));
  }
}

function environmentFor(plan, context, id, password, overrides) {
  const sources = serviceSources(context, plan.dockerfile);
  const hosts = Object.fromEntries(
    ['postgres', 'redis', 'rabbitmq', 'mongo'].map((role) => [role, `${id}-${role}`]),
  );
  const databases = databaseKeys(sources.all);
  const built = buildEnvironment({
    required: requiredEnvKeys(sources.config),
    databases,
    literals: plan.environment,
    hosts,
    password,
    random,
    overrides,
  });
  return { ...built, mongo: needsMongo(databases) };
}

async function check(options, owned) {
  const context = resolve(options.context ?? root);
  const compose = (kind) => read('docker', `docker-compose.prod.${kind}.yml`);
  const plan = readComposeService(compose('services'), compose('databases'), options.service);
  // A --context build gets its own tag, so --skip-build never starts an experiment by mistake.
  const image = `claw-start-check/${options.service}${options.context ? '-context' : ''}`;
  const id = `claw-start-check-${random(4)}`;
  const password = random(16);
  const { env, unknown, mongo } = environmentFor(plan, context, id, password, options.overrides);
  if (unknown.length > 0) console.log(`note: no throwaway value for ${unknown.join(', ')} (--env)`);
  if (!options.skipBuild) await build(plan, context, image);

  owned.networks.push(id);
  await docker(['network', 'create', '--internal', '--label', `${LABEL}=${id}`, id]);
  await startStores(owned, id, plan.images, password, mongo);
  const certs = plan.mountsCerts ? ['-v', `${join(root, 'certs')}:/certs:ro`] : [];
  const service = await start(owned, id, 'service', image, env, certs);
  if (await waitFor(service, plan.health, options.timeoutSeconds)) return true;

  const secrets = [
    password,
    ...Object.values(env).filter((value) => /^[0-9a-f]{40,}$/.test(value)),
  ];
  const log = redact(await docker(['logs', '--tail', '400', service]), secrets);
  console.log(startErrorLines(log).join('\n'));
  return false;
}

async function main() {
  const owned = { containers: [], networks: [] };
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => void cleanUp(owned).finally(() => process.exit(2)));
  }
  let code = 2;
  try {
    const options = parseArgs(process.argv.slice(2));
    const started = await check(options, owned);
    console.log(`${started ? 'PASS' : 'FAIL'}: ${options.service} image start`);
    code = started ? 0 : 1;
  } catch (error) {
    console.error(`start check could not run: ${error.message}`);
  } finally {
    await cleanUp(owned);
  }
  process.exitCode = code;
}

await main();
