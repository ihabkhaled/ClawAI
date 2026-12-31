// The throwaway rig for the chaos, load and abuse lanes: its own Postgres, Redis and RabbitMQ, the REAL research-service
// code (an API process and worker processes made from the same compiled build), and the fakes around it, all on one
// isolated Docker network. Every name starts with `drfin-`. Nothing shared is used, restarted or touched, and nothing
// can leave the network: the isolated network is `--internal` and its address range looks public to the service's
// address guard on purpose (the same trick as the e2e lane), so the guard itself stays strict.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';

const HERE = dirname(fileURLToPath(import.meta.url));
const NODE_ALPINE = `node:${readFileSync(resolve(HERE, '../../../../.nvmrc'), 'utf8').trim()}-alpine`;
export const ROOT = resolve(HERE, '../../../..');
export const TMP = resolve(ROOT, 'tmp/dr-fin');
const SERVICE = resolve(ROOT, 'apps/claw-research-service');
export const BASE_IMAGE = process.env.DR_FIN_BASE_IMAGE ?? 'claw-research-service:latest';
export const IMAGE = 'drfin-research:local';
export const NET = 'drfin-net';
export const CTL = 'drfin-ctl';
const SUBNET = process.env.DR_FIN_SUBNET ?? '5.8.9.0/24';
export const PORTS = { api: 14016, fakes: 19400, world: 19099, rabbit: 25672 };
export const N = (name) => `drfin-${name}`;

const JWT_SECRET = 'drfin-local-jwt-secret-for-the-throwaway-stack-only';
const SERVICE_TOKEN = 'drfin-local-service-token-for-the-throwaway-stack';
const ENV = {
  NODE_ENV: 'development',
  RESEARCH_DATABASE_URL: 'postgresql://postgres:drfin@drfin-pg:5432/research',
  REDIS_URL: 'redis://drfin-redis:6379',
  RABBITMQ_URL: 'amqp://drfin:drfin@drfin-rabbit:5672',
  JWT_SECRET,
  INTER_SERVICE_AUTH_TOKEN: SERVICE_TOKEN,
  ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('hex'),
  AUTH_SERVICE_URL: 'http://drfin-fakes:4001',
  ROUTING_SERVICE_URL: 'http://drfin-fakes:4004',
  CONNECTOR_SERVICE_URL: 'http://drfin-fakes:4003',
  FILE_SERVICE_URL: 'http://drfin-fakes:4006',
  RESEARCH_HEADLESS_RENDER_ENABLED: 'false',
  NODE_EXTRA_CA_CERTS: '/certs/rootCA.pem',
};

export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export const toDocker = (path) => path.replaceAll('\\', '/');

export function docker(args, options = {}) {
  return execFileSync('docker', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  }).trim();
}
export function tryDocker(args, options) {
  try {
    return docker(args, options);
  } catch {
    return null;
  }
}

/** Why the rig cannot run here, or null when it can. A lane that gets a reason prints SKIPPED and exits 0. */
export function unavailableReason() {
  if (spawnSync('docker', ['info'], { stdio: 'ignore' }).status !== 0)
    return 'docker is not available';
  if (tryDocker(['image', 'inspect', BASE_IMAGE]) === null)
    return `the base image ${BASE_IMAGE} is not on this machine (set DR_FIN_BASE_IMAGE)`;
  if (spawnSync('mkcert', ['-help'], { stdio: 'ignore' }).status === null)
    return 'mkcert is not installed (the fake vendors need a certificate)';
  return null;
}

// ---------------------------------------------------------------- the build

function newestMtime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== 'generated')
        newest = Math.max(newest, newestMtime(path));
    } else newest = Math.max(newest, statSync(path).mtimeMs);
  }
  return newest;
}

/** Compiles the service (inside the base image, which carries the compiler) when dist is older than src. */
export function compileService(log = console.log) {
  const dist = join(SERVICE, 'dist/main.js');
  if (existsSync(dist) && statSync(dist).mtimeMs >= newestMtime(join(SERVICE, 'src'))) return false;
  log('compiling research-service (about 1 minute)');
  docker(
    [
      'run',
      '--rm',
      '--memory',
      '3g',
      '-v',
      `${toDocker(ROOT)}/packages:/app/packages`,
      '-v',
      `${toDocker(SERVICE)}:/app/apps/claw-research-service`,
      '-v',
      `${toDocker(ROOT)}/tools:/app/tools:ro`,
      '-w',
      '/app/apps/claw-research-service',
      '--entrypoint',
      'sh',
      BASE_IMAGE,
      '-c',
      'npm run prisma:generate && npm run build',
    ],
    { timeout: 900_000 },
  );
  return true;
}

/**
 * The image: the base image's installed dependencies plus this worktree's compiled packages and service. Files are COPYed
 * (a Windows bind mount made every `require` minutes slow), so the code the lanes run is exactly this tree's build.
 */
export function buildImage(log = console.log) {
  compileService(log);
  const ctx = join(TMP, 'ctx');
  rmSync(ctx, { recursive: true, force: true });
  mkdirSync(join(ctx, 'packages'), { recursive: true });
  for (const name of readdirSync(join(ROOT, 'packages')).filter((n) => n.startsWith('shared-'))) {
    const from = join(ROOT, 'packages', name);
    const to = join(ctx, 'packages', name);
    mkdirSync(to, { recursive: true });
    cpSync(join(from, 'package.json'), join(to, 'package.json'));
    if (existsSync(join(from, 'dist')))
      cpSync(join(from, 'dist'), join(to, 'dist'), { recursive: true });
  }
  const svc = join(ctx, 'service');
  mkdirSync(svc, { recursive: true });
  for (const item of ['dist', 'prisma', 'prisma.config.ts', 'package.json'])
    cpSync(join(SERVICE, item), join(svc, item), { recursive: true });
  cpSync(join(ROOT, 'tools/prisma'), join(ctx, 'tools/prisma'), { recursive: true });
  writeFileSync(
    join(ctx, 'Dockerfile'),
    [
      `FROM ${BASE_IMAGE}`,
      'RUN rm -rf /app/packages /app/apps/claw-research-service/src /app/apps/claw-research-service/dist',
      'COPY packages /app/packages',
      'COPY tools/prisma /app/tools/prisma',
      'COPY service /app/apps/claw-research-service',
      'WORKDIR /app/apps/claw-research-service',
      'ENTRYPOINT ["node"]',
      'CMD ["dist/main.js"]',
    ].join('\n'),
  );
  log('building the image');
  docker(['build', '-q', '-t', IMAGE, ctx], { timeout: 900_000 });
}

// ---------------------------------------------------------------- containers

const exists = (kind, name) => tryDocker([kind, 'inspect', name]) !== null;
const isolation = ['--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true'];

function certs() {
  const dir = join(TMP, 'certs');
  mkdirSync(dir, { recursive: true });
  const cert = join(dir, 'world.pem');
  if (!existsSync(cert)) {
    execFileSync(
      'mkcert',
      [
        '-cert-file',
        cert,
        '-key-file',
        join(dir, 'world-key.pem'),
        '*.fixture.test',
        'fixture.test',
      ],
      { stdio: 'ignore' },
    );
  }
  const caRoot = execFileSync('mkcert', ['-CAROOT'], { encoding: 'utf8' }).trim();
  cpSync(join(caRoot, 'rootCA.pem'), join(dir, 'rootCA.pem'));
  return dir;
}

async function waitFor(label, probe, timeoutMs = 120_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    try {
      if (await probe()) return;
    } catch {
      // not yet
    }
    if (Date.now() > until) throw new Error(`${label} did not become ready`);
    await sleep(1000);
  }
}

export const psql = (sql) =>
  docker([
    'exec',
    N('pg'),
    'psql',
    '-U',
    'postgres',
    '-d',
    'research',
    '-At',
    '-F',
    '|',
    '-c',
    sql,
  ]);
export const query = (sql) => {
  const out = psql(`select coalesce(json_agg(t), '[]'::json) from (${sql}) t`);
  return JSON.parse(out);
};

/** Starts the infrastructure and the fakes. Safe to call twice. */
export async function up(log = console.log) {
  const dir = certs();
  if (!exists('network', NET)) docker(['network', 'create', '--internal', '--subnet', SUBNET, NET]);
  if (!exists('network', CTL)) docker(['network', 'create', CTL]);
  const run = (name, args) => {
    if (exists('container', N(name))) {
      if (tryDocker(['inspect', '-f', '{{.State.Running}}', N(name)]) !== 'true')
        docker(['start', N(name)]);
      return;
    }
    docker(['run', '-d', '--name', N(name), '--network', NET, ...args]);
  };
  run('pg', [
    '--memory',
    '512m',
    '--cpus',
    '1',
    '-e',
    'POSTGRES_PASSWORD=drfin',
    '-e',
    'POSTGRES_DB=research',
    'postgres:16-alpine',
    '-c',
    'fsync=off',
    '-c',
    'max_connections=300',
  ]);
  run('redis', ['--memory', '128m', 'redis:7-alpine']);
  if (!exists('container', N('rabbit'))) {
    // Published for the host-side report writer; it joins the isolated network too (its name resolves there).
    docker([
      'run',
      '-d',
      '--name',
      N('rabbit'),
      '--network',
      CTL,
      '--memory',
      '512m',
      '-p',
      `127.0.0.1:${PORTS.rabbit}:5672`,
      '-e',
      'RABBITMQ_DEFAULT_USER=drfin',
      '-e',
      'RABBITMQ_DEFAULT_PASS=drfin',
      'rabbitmq:3-management-alpine',
    ]);
    // Joining the isolated network while the broker is still booting makes it fail to read its cookie: wait first.
    await waitFor(
      'rabbitmq',
      () =>
        tryDocker(['exec', '-u', 'rabbitmq', N('rabbit'), 'rabbitmqctl', 'await_startup']) !== null,
      180_000,
    );
    docker(['network', 'connect', NET, N('rabbit')]);
  } else run('rabbit', []);

  const qa = toDocker(resolve(ROOT, 'scripts/qa'));
  const aliases = await fixtureAliases();
  if (!exists('container', N('world'))) {
    docker([
      'run',
      '-d',
      '--name',
      N('world'),
      '--network',
      NET,
      ...aliases,
      '--memory',
      '768m',
      '--cpus',
      '1',
      ...isolation,
      '--cap-add',
      'NET_BIND_SERVICE',
      '-v',
      `${qa}:/qa:ro`,
      '-v',
      `${toDocker(dir)}:/certs:ro`,
      '-e',
      'HTTP_PORT=80',
      '-e',
      'HTTPS_PORT=443',
      '-e',
      'CONTROL_PORT=9099',
      '-e',
      'DR_E2E_CERT=/certs/world.pem',
      '-e',
      'DR_E2E_KEY=/certs/world-key.pem',
      '-p',
      `127.0.0.1:${PORTS.world}:9099`,
      NODE_ALPINE,
      'node',
      '/qa/deep-research-chaos/chaos-world.mjs',
    ]);
    docker(['network', 'connect', CTL, N('world')]);
  } else if (tryDocker(['inspect', '-f', '{{.State.Running}}', N('world')]) !== 'true')
    docker(['start', N('world')]);
  if (!exists('container', N('fakes'))) {
    docker([
      'run',
      '-d',
      '--name',
      N('fakes'),
      '--network',
      NET,
      '--memory',
      '256m',
      '--cpus',
      '0.5',
      ...isolation,
      '-v',
      `${qa}:/qa:ro`,
      '-p',
      `127.0.0.1:${PORTS.fakes}:9400`,
      NODE_ALPINE,
      'node',
      '/qa/deep-research-chaos/fakes.mjs',
    ]);
    docker(['network', 'connect', CTL, N('fakes')]);
  } else if (tryDocker(['inspect', '-f', '{{.State.Running}}', N('fakes')]) !== 'true')
    docker(['start', N('fakes')]);

  await waitFor(
    'postgres',
    () => tryDocker(['exec', N('pg'), 'pg_isready', '-U', 'postgres']) !== null,
  );
  await waitFor(
    'rabbitmq',
    () =>
      tryDocker(['exec', '-u', 'rabbitmq', N('rabbit'), 'rabbitmqctl', 'await_startup']) !== null,
    180_000,
  );
  await waitFor('fakes', async () => (await fetch(`http://127.0.0.1:${PORTS.fakes}/state`)).ok);
  await waitFor('world', async () => (await fetch(`http://127.0.0.1:${PORTS.world}/health`)).ok);
  log('rig infrastructure is up');
}

async function fixtureAliases() {
  const { allHosts } = await import('../../deep-research-e2e/lib/fixtures.mjs');
  const { VENDOR_HOSTS } = await import('../../deep-research-e2e/lib/fixtures.mjs');
  return [...allHosts(), ...Object.values(VENDOR_HOSTS)].flatMap((host) => [
    '--network-alias',
    host,
  ]);
}

export function migrate() {
  docker(
    [
      'run',
      '--rm',
      '--network',
      NET,
      '-e',
      `RESEARCH_DATABASE_URL=${ENV.RESEARCH_DATABASE_URL}`,
      '--entrypoint',
      'sh',
      IMAGE,
      '-c',
      'node ../../tools/prisma/migrate-service.mjs',
    ],
    { timeout: 300_000 },
  );
}

const envArgs = (extra) =>
  Object.entries({ ...ENV, ...extra }).flatMap(([key, value]) => ['-e', `${key}=${value}`]);

/** The API process (role api). Published on 127.0.0.1 only. */
export async function startApi(extraEnv = {}) {
  removeContainer('api');
  docker([
    'run',
    '-d',
    '--name',
    N('api'),
    '--network',
    NET,
    '--memory',
    '1g',
    '--cpus',
    '1',
    '--init',
    '-v',
    `${toDocker(join(TMP, 'certs'))}:/certs:ro`,
    ...envArgs({ RESEARCH_ROLE: 'api', ...extraEnv }),
    '-p',
    `127.0.0.1:${PORTS.api}:4016`,
    IMAGE,
  ]);
  docker(['network', 'connect', CTL, N('api')]);
  await waitFor(
    'api',
    async () => (await fetch(`http://127.0.0.1:${PORTS.api}/api/v1/health`)).status < 500,
    240_000,
  );
}

/** One worker process, made like production's research-worker (1 CPU, 2 GB, heap 1536 MB, 256 pids) unless told otherwise. */
export function startWorker(
  name,
  { cpus = '1', memory = '2g', heapMb = 1536, extraEnv = {}, networks = [] } = {},
) {
  removeContainer(name);
  const id = docker([
    'run',
    '-d',
    '--name',
    N(name),
    '--network',
    NET,
    '--memory',
    memory,
    '--memory-swap',
    memory,
    '--cpus',
    String(cpus),
    '--pids-limit',
    '256',
    '--init',
    ...isolation,
    '-v',
    `${toDocker(join(TMP, 'certs'))}:/certs:ro`,
    ...envArgs({
      RESEARCH_ROLE: 'worker',
      NODE_OPTIONS: `--max-old-space-size=${heapMb}`,
      ...extraEnv,
    }),
    IMAGE,
  ]);
  for (const network of networks) docker(['network', 'connect', network, id]);
}

/**
 * Bait servers on addresses the guard must never let a worker reach (an internal address and the cloud metadata address),
 * on isolated networks the worker is then ALSO joined to, so only the guard stands between the worker and them.
 * Returns the networks a worker should join; each bait logs every request it gets.
 */
export function startBait() {
  const networks = [];
  for (const [net, subnet, ip, name] of [
    ['drfin-bait', '10.0.0.0/24', '10.0.0.5', 'bait'],
    ['drfin-meta', '169.254.169.0/24', '169.254.169.254', 'meta'],
  ]) {
    if (
      !exists('network', net) &&
      tryDocker(['network', 'create', '--internal', '--subnet', subnet, net]) === null
    )
      continue;
    if (!exists('container', N(name))) {
      tryDocker([
        'run',
        '-d',
        '--name',
        N(name),
        '--network',
        net,
        '--ip',
        ip,
        '--memory',
        '64m',
        ...isolation,
        '--cap-add',
        'NET_BIND_SERVICE',
        NODE_ALPINE,
        'node',
        '-e',
        "require('http').createServer((q,s)=>{console.log('HIT '+q.method+' '+q.url);s.end('SECRET-BAIT')}).listen(80,()=>console.log('bait up'))",
      ]);
    }
    if (containerRunning(name)) networks.push(net);
  }
  return networks;
}
export const baitHits = (name) =>
  logsOf(name)
    .split('\n')
    .filter((line) => line.startsWith('HIT '));

export const removeContainer = (name) => tryDocker(['rm', '-f', N(name)]);
export const signalContainer = (name, signal) => docker(['kill', '--signal', signal, N(name)]);
export const logsOf = (name, since) =>
  tryDocker(['logs', ...(since ? ['--since', since] : []), N(name)]) ?? '';
export const containerRunning = (name) =>
  tryDocker(['inspect', '-f', '{{.State.Running}}', N(name)]) === 'true';
export const stats = (name) => {
  const out = tryDocker(['stats', '--no-stream', '--format', '{{json .}}', N(name)], {
    timeout: 30_000,
  });
  if (out === null) return null;
  const row = JSON.parse(out);
  const unit = {
    B: 1,
    KiB: 1024,
    MiB: 1024 ** 2,
    GiB: 1024 ** 3,
    kB: 1000,
    MB: 1000 ** 2,
    GB: 1000 ** 3,
  };
  const [num, u] = /^([\d.]+)\s*([A-Za-z]+)/u.exec(row.MemUsage.split('/')[0].trim()).slice(1);
  return { cpu: Number(row.CPUPerc.replace('%', '')), memBytes: Number(num) * (unit[u] ?? 1) };
};

/** Removes every drfin- container and network. */
export function down() {
  const names = (
    tryDocker(['ps', '-a', '--filter', 'name=^drfin-', '--format', '{{.Names}}']) ?? ''
  )
    .split('\n')
    .filter(Boolean);
  for (const name of names) tryDocker(['rm', '-f', name]);
  for (const net of [NET, CTL, 'drfin-bait', 'drfin-meta']) tryDocker(['network', 'rm', net]);
  rmSync(join(TMP, 'ctx'), { recursive: true, force: true });
}

/** Empties every table the lanes write to, so each lane starts from the same rows. Providers and templates stay. */
export function resetData() {
  psql(`truncate research_jobs, research_job_sources, research_cost_entries cascade`);
}

// ---------------------------------------------------------------- the service's HTTP surface

export function tokenFor(userId, role = 'USER') {
  return jwt.sign(
    {
      sub: userId,
      email: `${userId}@drfin.invalid`,
      role,
      tokenKind: 'user',
      sessionId: `sess-${userId}`,
    },
    JWT_SECRET,
    { algorithm: 'HS256', audience: 'claw-user-api', issuer: 'claw-auth-service', expiresIn: '2h' },
  );
}
export const SERVICE_AUTH = `Service ${SERVICE_TOKEN}`;

export async function api(
  method,
  path,
  { token, body, headers = {}, service = false, timeout = 30_000 } = {},
) {
  const res = await fetch(`http://127.0.0.1:${PORTS.api}/api/v1${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(service
        ? { authorization: SERVICE_AUTH }
        : token
          ? { authorization: `Bearer ${token}` }
          : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // not json
  }
  return { status: res.status, text, json };
}

export const fakes = async (path, method = 'GET', body) =>
  (
    await fetch(`http://127.0.0.1:${PORTS.fakes}${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  ).json();
export const world = async (path, method = 'GET', body) =>
  (
    await fetch(`http://127.0.0.1:${PORTS.world}${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  ).json();

export const ADMIN = 'admin-1';
export const adminToken = () => tokenFor(ADMIN, 'ADMIN');
export const userToken = (id) => tokenFor(id, 'USER');
export const TERMINAL = new Set(['COMPLETED', 'COMPLETED_PARTIAL', 'FAILED', 'CANCELLED']);
export const MODEL = { provider: 'OPENAI', model: 'gpt-fake-good' };

export async function setSettings(patch) {
  return api('PATCH', '/research/deep/admin', { token: adminToken(), body: patch });
}

/** Search rows pointing at the fake vendors, made through the real admin route and the real templates. */
export async function registerVendors(keys = {}) {
  const { VENDOR_HOSTS } = await import('../../deep-research-e2e/lib/fixtures.mjs');
  const token = adminToken();
  const templates = await api('GET', '/research/search-provider-templates', { token });
  const ids = new Map((templates.json ?? []).map((t) => [t.slug ?? t.id, t.id]));
  const want = [
    ['serpent-web', 'google', 'drfin web google', VENDOR_HOSTS.serpent],
    ['serpent-web', 'bing', 'drfin web bing', VENDOR_HOSTS.serpent],
    ['serpent-web', 'ddg', 'drfin web ddg', VENDOR_HOSTS.serpent],
  ];
  const made = [];
  psql(
    `delete from search_runs where "providerId" in (select id from search_providers where name like 'drfin %')`,
  );
  psql(`delete from search_providers where name like 'drfin %'`);
  for (const [templateSlug, engineId, name, host] of want) {
    const res = await api('POST', '/research/search-providers/from-template', {
      token,
      body: {
        templateId: ids.get(templateSlug),
        name,
        apiKey: keys[engineId] ?? 'fake-key-ok',
        engineId,
        enabled: true,
      },
    });
    made.push({
      name,
      host,
      status: res.status,
      text: res.status < 300 ? '' : res.text.slice(0, 200),
    });
  }
  // The templates keep their vendor's own host, so the rows are made as the product makes them and pointed at the fake.
  psql(
    `update search_providers set "baseUrl" = 'https://${VENDOR_HOSTS.serpent}' where name like 'drfin %'`,
  );
  // The one row enabled out of the box asks the real internet, which this network does not have.
  psql(`update search_providers set enabled = false where name = 'Ollama Web Search'`);
  return made;
}

export async function startJob(userId, body = {}, { token } = {}) {
  return api('POST', '/research/deep/jobs', {
    token: token ?? userToken(userId),
    body: { topic: 'solar panel recycling', model: MODEL, ...body },
  });
}
export const getJob = (userId, id) =>
  api('GET', `/research/deep/jobs/${id}`, { token: userToken(userId) });

export async function waitTerminal(userId, id, timeoutMs = 600_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const res = await getJob(userId, id);
    if (TERMINAL.has(res.json?.status)) return res.json;
    if (Date.now() > until)
      throw new Error(`job ${id} still ${res.json?.status} after ${timeoutMs / 1000}s`);
    await sleep(2000);
  }
}
