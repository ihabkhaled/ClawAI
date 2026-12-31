#!/usr/bin/env node
// Proof of the highlight worker's network boundary (ADR-237, ADR-259) with real containers, in a THROWAWAY compose
// project. It never touches the dev or production stack: every container, network and volume carries a random
// `hlproof-` prefix, nothing is published except one random loopback port, and all of it is removed at the end.
//
// The project is derived from the REAL production compose files: each service's `networks` list, the network
// definitions, the worker's environment, limits and healthcheck, and both sidecars' commands and healthchecks
// are copied from them. pg-live, redis, rabbitmq, live-service (it migrates and writes the restricted role),
// highlight-db-relay, highlight-egress, highlight-clamav (the upload scanner: the pinned official image with the
// real infra/clamav configuration) and highlight-worker are real; every other datastore and service is a
// stand-in that really listens. For comparison one container sits where the worker used to sit (claw-network),
// one on a plain `internal: true` network, and a host-network listener stands for "a service on the Docker host".
//
// Needs: the dev image `claw-live-service:latest` (Linux node_modules, ffmpeg, yt-dlp) and a compiled dist of
// the current source. In apps/claw-live-service:
//   node ../../tools/typescript/run-ts7.mjs -p tsconfig.build.json
//   node ../../tools/typescript/copy-generated-prisma.mjs
//   npx tsc-alias -p tsconfig.build.json -f
// Usage: node scripts/qa/highlight-worker-network-proof.mjs     (exit 0 = every expectation held)

import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { randomBytes, randomInt } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers';

import { parse, stringify } from 'yaml';

import { repoPath } from '../../tools/lib/repo.mjs';

const IMAGE = process.env.HIGHLIGHT_PROOF_IMAGE ?? 'claw-live-service:latest';
const PREFIX = `hlproof-${randomBytes(3).toString('hex')}`;
const APP = '/app/apps/claw-live-service';
const HOST_PORT = 39_000 + randomInt(200);
const STAND_IN_EXTRA_PORTS = [80, 443];
// A probe closes as soon as it is connected: without an error handler the first reset would end the listener
// and every later "blocked" would only mean "nobody is there".
const listenerOn = (port, greeting, host) =>
  `require('net').createServer((s) => { s.on('error', () => {}); s.end('${greeting}'); }).listen(${port}${host})`;

const slashes = (path) => path.replaceAll('\\', '/');
const secret = () => randomBytes(32).toString('hex');
const compose = (file) => parse(readFileSync(repoPath(`docker/${file}`), 'utf8'));
const DATABASES = compose('docker-compose.prod.databases.yml');
const SERVICES = compose('docker-compose.prod.services.yml');
const ALL = { ...DATABASES.services, ...SERVICES.services };

const failures = [];
function expect(label, actual, wanted) {
  const ok = wanted instanceof RegExp ? wanted.test(actual) : actual === wanted;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(66)} ${actual}`);
  if (!ok) failures.push(`${label}: got ${actual}, wanted ${String(wanted)}`);
}

function docker(args, { input, env, timeout = 600_000, allowFailure = false } = {}) {
  const result = spawnSync('docker', args, {
    encoding: 'utf8',
    input,
    timeout,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, MSYS_NO_PATHCONV: '1', ...env },
  });
  if (result.status !== 0 && !allowFailure) {
    throw new Error(
      `docker ${args.slice(0, 6).join(' ')} failed (${String(result.status)}): ${result.stderr}`,
    );
  }
  return `${result.stdout}`.trim();
}

const networksOf = (service) =>
  Array.isArray(service.networks) ? service.networks : Object.keys(service.networks ?? {});

/** The container ports a compose service listens on, as far as the file says. */
function portsOf(name, service) {
  const published = (service.ports ?? []).map((entry) => Number(String(entry).split(':').at(-1)));
  const probed = [
    ...JSON.stringify(service.healthcheck ?? {}).matchAll(/localhost:(\d{2,5})/gu),
  ].map((match) => Number(match[1]));
  const known = { redis: [6379], rabbitmq: [5672, 15_672], mongodb: [27_017], clamav: [3310] };
  const database = name.startsWith('pg-') ? [5432] : [];
  return [...new Set([...published, ...probed, ...database, ...(known[name] ?? [])])].filter(
    (port) => Number.isInteger(port) && port > 0,
  );
}

// --- the throwaway project --------------------------------------------------------------------------------
const REAL = [
  'pg-live',
  'redis',
  'rabbitmq',
  'live-service',
  'highlight-db-relay',
  'highlight-egress',
  'highlight-clamav',
  'highlight-worker',
];

function buildProject(certs, secrets) {
  const dist = slashes(repoPath('apps/claw-live-service/dist'));
  const packages = readdirSync(repoPath('packages'))
    .filter((name) => existsSync(repoPath(`packages/${name}/dist`)))
    .map((name) => `${slashes(repoPath(`packages/${name}/dist`))}:/app/packages/${name}/dist:ro`);
  const code = [`${dist}:${APP}/dist:ro`, ...packages];
  const appContainer = (name, extra) => ({
    image: IMAGE,
    working_dir: APP,
    networks: networksOf(ALL[name]),
    ...extra,
  });
  const copy = (name, keys) =>
    Object.fromEntries(
      keys.filter((key) => ALL[name][key] !== undefined).map((key) => [key, ALL[name][key]]),
    );
  const hardening = [
    'healthcheck',
    'init',
    'read_only',
    'mem_limit',
    'memswap_limit',
    'pids_limit',
    'cpus',
    'cap_drop',
    'security_opt',
  ];

  const services = {
    'pg-live': {
      image: ALL['pg-live'].image,
      environment: {
        POSTGRES_USER: 'claw',
        POSTGRES_PASSWORD: secrets.postgres,
        POSTGRES_DB: 'claw_live',
      },
      volumes: ['pg-live-data:/var/lib/postgresql/data'],
      healthcheck: {
        test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U claw -d claw_live'],
        interval: '3s',
        retries: 40,
      },
      networks: networksOf(ALL['pg-live']),
    },
    redis: { image: ALL.redis.image, networks: networksOf(ALL.redis) },
    rabbitmq: {
      image: ALL.rabbitmq.image,
      healthcheck: {
        test: ['CMD-SHELL', 'rabbitmq-diagnostics -q check_port_connectivity'],
        interval: '5s',
        retries: 40,
      },
      networks: networksOf(ALL.rabbitmq),
    },
    'live-service': appContainer('live-service', {
      entrypoint: ['sh', '-c'],
      command: [
        // The CLI is in the workspace's own node_modules on some images and hoisted to the repository root on others
        // (`$$` is compose's escape for a literal dollar sign).
        'P=./node_modules/.bin/prisma7; [ -x "$$P" ] || P=../../node_modules/.bin/prisma7; "$$P" migrate deploy >/dev/null && node prisma/seeders/live-policy.seeder.cjs && exec node dist/main.js',
      ],
      environment: {
        NODE_ENV: 'production',
        LIVE_ROLE: 'api',
        LIVE_SERVICE_PORT: '4022',
        LIVE_DATABASE_URL: `postgresql://claw:${secrets.postgres}@pg-live:5432/claw_live`,
        REDIS_URL: 'redis://redis:6379',
        RABBITMQ_URL: 'amqp://guest:guest@rabbitmq:5672',
        AUTH_SERVICE_URL: 'https://auth-service:4001',
        CHAT_SERVICE_URL: 'https://chat-service:4002',
        CONNECTOR_SERVICE_URL: 'https://connector-service:4003',
        FILE_SERVICE_URL: 'https://file-service:4006',
        FILE_GENERATION_SERVICE_URL: 'https://file-generation-service:4018',
        INTER_SERVICE_AUTH_TOKEN: secrets.interService,
        JWT_SECRET: secrets.jwt,
        HIGHLIGHT_WORKER_TOKEN: secrets.worker,
        HTTPS_CERT_PATH: '/certs/server.crt',
        HTTPS_KEY_PATH: '/certs/server.key',
        NODE_EXTRA_CA_CERTS: '/certs/rootCA.pem',
      },
      // The image may be older than the source: migrations and the seeder come from this checkout.
      volumes: [
        ...code,
        `${slashes(repoPath('apps/claw-live-service/prisma'))}:${APP}/prisma:ro`,
        `${slashes(repoPath('apps/claw-live-service/prisma7.config.ts'))}:${APP}/prisma7.config.ts:ro`,
        `${certs}:/certs:ro`,
      ],
      // Production publishes 127.0.0.1:4022 from this container: a second, internal network must not break it.
      ports: ['127.0.0.1::4022'],
      depends_on: {
        'pg-live': { condition: 'service_healthy' },
        rabbitmq: { condition: 'service_healthy' },
        redis: { condition: 'service_started' },
      },
      healthcheck: { ...ALL['live-service'].healthcheck, interval: '5s', retries: 40 },
    }),
    'highlight-db-relay': appContainer('highlight-db-relay', {
      ...copy('highlight-db-relay', [...hardening, 'command', 'depends_on']),
      user: '1001:1001',
      volumes: code,
    }),
    'highlight-egress': appContainer('highlight-egress', {
      ...copy('highlight-egress', [...hardening, 'command']),
      user: '1001:1001',
      volumes: code,
    }),
    // The upload scanner: the real image, entry point, user, mounts and limits of the production file.
    'highlight-clamav': {
      ...copy('highlight-clamav', [
        ...hardening,
        'image',
        'user',
        'entrypoint',
        'tmpfs',
        'networks',
        'stop_grace_period',
      ]),
      volumes: [
        'highlight-clamav-data:/var/lib/clamav',
        `${slashes(repoPath('infra/clamav'))}:/etc/claw-clamav:ro`,
      ],
    },
    'highlight-worker': appContainer('highlight-worker', {
      ...copy('highlight-worker', [...hardening, 'environment', 'depends_on']),
      entrypoint: ['node', 'dist/main.js'],
      // The dev image's engine heartbeat path, as production mounts it.
      volumes: [
        ...code,
        `${certs}/rootCA.pem:/certs/rootCA.pem:ro`,
        'highlight-work-data:/var/lib/claw-highlights/work',
        'highlight-clips-data:/var/lib/claw-highlights/clips',
      ],
    }),
    // Where the worker used to be.
    'before-worker': {
      image: IMAGE,
      entrypoint: ['sleep', 'infinity'],
      cap_drop: ['ALL'],
      networks: ['claw-network'],
    },
    // `internal: true` without the two gateway options: why they are there.
    'plain-internal': {
      image: IMAGE,
      entrypoint: ['sleep', 'infinity'],
      cap_drop: ['ALL'],
      networks: ['plain-internal-net'],
    },
    'docker-host': {
      image: IMAGE,
      network_mode: 'host',
      entrypoint: [
        'node',
        '-e',
        `${listenerOn(HOST_PORT, 'HOST', ", '0.0.0.0'")}; setInterval(() => {}, 1000)`,
      ],
    },
  };

  // One stand-in per shared network answers for every other service on it, on the ports they use.
  const standIns = {};
  for (const [name, service] of Object.entries(ALL)) {
    if (REAL.includes(name)) continue;
    for (const network of networksOf(service)) {
      if (network.startsWith('highlight-')) {
        throw new Error(`${name} is on ${network}: a stand-in must never join a worker network`);
      }
      standIns[network] ??= { aliases: [], ports: new Set(STAND_IN_EXTRA_PORTS) };
      standIns[network].aliases.push(name);
      for (const port of portsOf(name, service)) standIns[network].ports.add(port);
    }
  }
  for (const [network, { aliases, ports }] of Object.entries(standIns)) {
    services[`stand-in-${network}`] = {
      image: IMAGE,
      entrypoint: [
        'node',
        '-e',
        `for (const p of ${JSON.stringify([...ports])}) ${listenerOn('p', 'STAND-IN', '').replace('${p}', 'p')}; setInterval(() => {}, 1000)`,
      ],
      networks: { [network]: { aliases } },
    };
  }

  const used = new Set(
    Object.values(services).flatMap((service) =>
      service.network_mode === undefined ? networksOf(service) : [],
    ),
  );
  const networks = Object.fromEntries(
    [...used].map((key) => {
      if (key === 'plain-internal-net') return [key, { name: `${PREFIX}-${key}`, internal: true }];
      const real = { ...(SERVICES.networks[key] ?? { driver: 'bridge' }) };
      delete real.external;
      return [key, { ...real, name: `${PREFIX}-${key}` }];
    }),
  );
  return {
    name: PREFIX,
    services,
    networks,
    volumes: {
      'pg-live-data': {},
      'highlight-work-data': {},
      'highlight-clips-data': {},
      'highlight-clamav-data': {},
    },
  };
}

/** A throwaway CA and a certificate for `live-service`, made inside a container. */
function makeCertificates(directory) {
  const script = [
    'cd /out',
    'openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout ca.key -out rootCA.pem -subj /CN=hlproof-ca 2>/dev/null',
    'openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj /CN=live-service 2>/dev/null',
    "printf 'subjectAltName=DNS:live-service,DNS:localhost' > san.ext",
    'openssl x509 -req -in server.csr -CA rootCA.pem -CAkey ca.key -CAcreateserial -days 2 -extfile san.ext -out server.crt 2>/dev/null',
    'chmod 0644 rootCA.pem server.crt server.key',
  ].join(' && ');
  docker([
    'run',
    '--rm',
    '--network',
    'none',
    '-v',
    `${directory}:/out`,
    '--entrypoint',
    'sh',
    IMAGE,
    '-c',
    script,
  ]);
}

// --- probes (run inside a container) ----------------------------------------------------------------------
const CONNECT_PROBE = `
const net = require('node:net');
const targets = JSON.parse(process.argv[1]);
const tcp = ([host, port]) => new Promise((done) => {
  const socket = net.connect({ host, port });
  const end = (value) => { clearTimeout(timer); socket.destroy(); done(value); };
  const timer = setTimeout(() => end('BLOCKED(timeout)'), 4000);
  socket.once('connect', () => end('CONNECTED'));
  socket.once('error', (error) => end('BLOCKED(' + error.code + ')'));
});
Promise.all(targets.map(tcp)).then((results) => console.log(JSON.stringify(results)));
`;

function connectAll(container, targets) {
  const out = docker([
    'exec',
    '-w',
    APP,
    container,
    'node',
    '-e',
    CONNECT_PROBE,
    JSON.stringify(targets),
  ]);
  return JSON.parse(out.split('\n').at(-1));
}

/** Runs an ES module from stdin inside a container, from the app directory; its last line is JSON. */
function runModule(container, source, argument) {
  const out = docker(
    [
      'exec',
      '-i',
      '-w',
      APP,
      container,
      'node',
      '--input-type=module',
      '-',
      JSON.stringify(argument),
    ],
    { input: source, timeout: 180_000 },
  );
  return JSON.parse(out.split('\n').at(-1));
}

const TUNNEL_PROBE = `
const { openEgressTunnel } = await import('${APP}/dist/modules/sources/utilities/egress-upstream.utility.js');
const targets = JSON.parse(process.argv[2]);
const results = [];
for (const [host, port] of targets) {
  const tunnel = await openEgressTunnel({ host: 'highlight-egress', port: 3128 }, { host, port }, 15000);
  tunnel.socket?.destroy();
  results.push(tunnel.socket ? 'OPENED(200)' : 'REFUSED(' + tunnel.status + ')');
}
console.log(JSON.stringify(results));
process.exit(0);
`;

// The worker's own classes, wired as its module wires them: yt-dlp behind the per-run guard that chains to
// highlight-egress, and the share-link request shape (a pinned GET that follows nothing) over the tunnel.
const TOOL_PROBE = `
import { spawn } from 'node:child_process';
import { connect as tlsConnect } from 'node:tls';
const base = '${APP}/dist';
const { EgressProxyService } = await import(base + '/modules/sources/services/egress-proxy.service.js');
const { SourceUrlGuardService } = await import(base + '/modules/sources/services/source-url-guard.service.js');
const { openEgressTunnel } = await import(base + '/modules/sources/utilities/egress-upstream.utility.js');
const { pinnedGet } = await import(base + '/common/utilities/pinned-request.utility.js');
const upstream = { host: 'highlight-egress', port: 3128 };
const ytdlp = (args) => new Promise((done) => {
  const child = spawn('yt-dlp', ['--no-config', '--no-cache-dir', '--socket-timeout', '15', '--retries', '0', ...args], { env: { PATH: process.env.PATH, HOME: '/tmp' } });
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => (out += chunk));
  child.stderr.on('data', (chunk) => (err += chunk));
  const timer = setTimeout(() => child.kill('SIGKILL'), 90000);
  child.on('close', (code) => { clearTimeout(timer); done({ code, out: out.trim(), err: err.trim().split('\\n').at(-1) ?? '' }); });
});
// Public sample videos: a real platform first, then a plain file. A site may serve a bot check on any day, so
// the first one that answers counts.
const videos = ['https://www.youtube.com/watch?v=aqz-KE-bpKQ', 'https://media.w3.org/2010/05/sintel/trailer.mp4'];
const service = new EgressProxyService(new SourceUrlGuardService(), upstream);
const run = await service.openRun({ maxDownstreamBytes: 64n * 1024n * 1024n });
let video = videos[0];
let through = { code: 1, out: '', err: '' };
for (const candidate of videos) {
  video = candidate;
  through = await ytdlp(['--js-runtimes', 'node', '--proxy', run.url, '--skip-download', '--print', '%(ext)s', candidate]);
  if (through.code === 0) break;
}
const bytesThrough = run.stats().bytesDown;
const insideRun = await ytdlp(['--proxy', run.url, '--skip-download', '--print', 'id', 'http://pg-auth/x.mp4']);
await run.close();
const direct = await ytdlp(['--js-runtimes', 'node', '--skip-download', '--print', '%(ext)s', video]);
let share = 'no tunnel';
const tunnel = await openEgressTunnel(upstream, { host: 'google.com', port: 443 }, 15000);
if (tunnel.socket) {
  const connection = tlsConnect({ socket: tunnel.socket, servername: 'google.com' });
  connection.on('error', () => connection.destroy());
  share = await pinnedGet(new URL('https://google.com/'), [], { timeoutMs: 15000, maxBytes: 65536, connection })
    .then((answer) => 'ANSWER ' + answer.status, (error) => error.code + ' ' + (error.location ?? ''));
  connection.destroy();
}
console.log(JSON.stringify({
  through: 'exit=' + through.code + ' ' + (through.out || through.err),
  site: new URL(video).host,
  bytes: bytesThrough > 0n ? 'counted' : 'none',
  inside: 'exit=' + insideRun.code,
  direct: 'exit=' + direct.code + ' ' + (direct.out || direct.err).slice(0, 80),
  share,
}));
process.exit(0);
`;

// The worker's own scanner client (the compiled class, over the real network) scans files it writes on its work volume:
// a clean file, and the standard EICAR test file built from two halves (it is not malware; every engine flags it).
const SCAN_PROBE = `
import { mkdir, rm, writeFile } from 'node:fs/promises';
const { HighlightClamdClient } = await import('${APP}/dist/modules/highlights/upload-check/clients/highlight-clamd.client.js');
const directory = '/var/lib/claw-highlights/work/scan-proof';
await mkdir(directory, { recursive: true });
const client = new HighlightClamdClient();
const scan = async (name, content) => {
  const path = directory + '/' + name;
  await writeFile(path, content);
  try {
    const verdict = await client.scanFile(path, BigInt(content.length), BigInt(content.length), new AbortController().signal);
    return verdict.kind;
  } catch (error) {
    return 'NO-VERDICT(' + (error.failure ?? error.name) + ')';
  }
};
const eicar = Buffer.from('X5O!P%@AP[4\\\\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*', 'latin1');
const out = {
  clean: await scan('clean.bin', Buffer.alloc(2_000_000, 'a clean video would be here ')),
  eicar: await scan('eicar.bin', eicar),
};
await rm(directory, { recursive: true, force: true });
console.log(JSON.stringify(out));
process.exit(0);
`;

const DATABASE_PROBE = `
import pg from 'pg';
import { hkdfSync } from 'node:crypto';
// The same derivation as the service (deriveHighlightWorkerDbPassword: HKDF-SHA256 of the worker token).
const password = Buffer.from(hkdfSync('sha256', process.env.HIGHLIGHT_WORKER_TOKEN, '', 'claw:highlight-worker:postgres:v1', 32)).toString('hex');
const attempt = async (user, secretValue, sql) => {
  const client = new pg.Client({ host: 'highlight-db-relay', port: 5432, database: 'claw_live', user, password: secretValue, connectionTimeoutMillis: 8000 });
  try {
    await client.connect();
    const answer = await client.query(sql);
    return 'OK ' + Object.values(answer.rows[0] ?? {}).join(' ');
  } catch (error) {
    return 'REFUSED ' + (error.code ?? error.message);
  } finally {
    await client.end().catch(() => {});
  }
};
console.log(JSON.stringify({
  role: await attempt('claw_highlight_worker', password, 'select current_user, rolsuper from pg_roles where rolname = current_user'),
  money: await attempt('claw_highlight_worker', password, 'select count(*) from highlight_usage_charges'),
  owner: await attempt('claw', 'guess-' + Date.now(), 'select 1'),
  ownerWithRolePassword: await attempt('claw', password, 'select 1'),
}));
process.exit(0);
`;

// --- run --------------------------------------------------------------------------------------------------
function containerId(project, service) {
  return docker([...project, 'ps', '-aq', service]);
}

function inspect(id) {
  return JSON.parse(docker(['inspect', id]))[0];
}

async function waitHealthy(project, service, seconds) {
  const deadline = Date.now() + seconds * 1000;
  for (;;) {
    const id = containerId(project, service);
    const state = id === '' ? undefined : inspect(id).State;
    if (state?.Health?.Status === 'healthy') return id;
    if (state?.Status === 'exited' || Date.now() > deadline) {
      console.log(docker([...project, 'logs', '--tail', '40', service], { allowFailure: true }));
      throw new Error(`${service} did not become healthy (${state?.Status ?? 'absent'})`);
    }
    await new Promise((done) => setTimeout(done, 3000));
  }
}

/** Verified against the throwaway CA of this run (the certificate names localhost). */
function publishedHealth(port, ca) {
  return new Promise((done) => {
    const call = request(
      {
        host: '127.0.0.1',
        port,
        path: '/api/v1/health',
        ca,
        servername: 'localhost',
        timeout: 8000,
      },
      (response) => {
        response.resume();
        done(`HTTP ${String(response.statusCode)}`);
      },
    );
    call.on('timeout', () => call.destroy(new Error('timeout')));
    call.on('error', (error) => done(`ERROR ${error.message}`));
    call.end();
  });
}

async function main() {
  if (!existsSync(repoPath('apps/claw-live-service/dist/highlight-egress.main.js'))) {
    throw new Error('compile apps/claw-live-service first (see the header of this file)');
  }
  const directory = mkdtempSync(join(tmpdir(), `${PREFIX}-`));
  const certs = slashes(directory);
  const secrets = {
    postgres: secret(),
    interService: secret(),
    jwt: secret(),
    worker: secret(),
  };
  const file = join(directory, 'compose.yml');
  const project = ['compose', '-p', PREFIX, '-f', file];
  console.log(`throwaway project ${PREFIX} (image ${IMAGE})`);
  try {
    makeCertificates(certs);
    const definition = buildProject(certs, secrets);
    // The worker's environment is the real one: compose fills these two names.
    writeFileSync(file, stringify(definition, { aliasDuplicateObjects: false }));
    docker([...project, 'up', '-d', '--wait', '--wait-timeout', '420'], {
      env: { HIGHLIGHT_WORKER_TOKEN: secrets.worker, PG_LIVE_DB: 'claw_live' },
      allowFailure: true,
    });
    const ids = {};
    for (const service of [
      'live-service',
      'highlight-db-relay',
      'highlight-egress',
      'highlight-clamav',
    ]) {
      ids[service] = await waitHealthy(project, service, 300);
    }
    ids.worker = await waitHealthy(project, 'highlight-worker', 300);
    for (const service of ['before-worker', 'plain-internal', 'docker-host', 'redis', 'pg-live']) {
      ids[service] = containerId(project, service);
    }

    console.log('\n[1] the real containers on the real network layout');
    for (const service of [
      'live-service',
      'highlight-db-relay',
      'highlight-egress',
      'highlight-clamav',
      'worker',
    ]) {
      const state = inspect(ids[service]).State.Health.Status;
      expect(`${service} healthcheck (copied from the production compose)`, state, 'healthy');
    }
    const attached = Object.keys(inspect(ids.worker).NetworkSettings.Networks).sort();
    expect(
      'networks of the worker container',
      attached.join(','),
      `${PREFIX}-highlight-egress,${PREFIX}-highlight-link,${PREFIX}-highlight-scan`,
    );
    const interfaces = docker([
      'exec',
      ids.worker,
      'node',
      '-e',
      "const r = require('node:fs').readFileSync('/proc/net/route', 'utf8').split('\\n').slice(1).filter(Boolean).map((l) => l.split('\\t')[1]); const six = Object.entries(require('node:os').networkInterfaces()).flatMap(([n, a]) => a.filter((x) => n !== 'lo' && x.family === 'IPv6')); console.log((r.includes('00000000') ? 'has-default-route' : 'no-default-route') + ' ipv6-addresses=' + six.length)",
    ]);
    expect('worker routing table', interfaces, 'no-default-route ipv6-addresses=0');

    // Every address a container could aim at.
    const ipsOf = (id) =>
      Object.values(inspect(id).NetworkSettings.Networks).map((entry) => entry.IPAddress);
    const sharedStandIn = ipsOf(containerId(project, 'stand-in-claw-network'))[0];
    const scraperStandIn = containerId(project, 'stand-in-claw-scrapers');
    const hostAddresses = JSON.parse(
      docker([
        'exec',
        ids['docker-host'],
        'node',
        '-e',
        "console.log(JSON.stringify(Object.entries(require('node:os').networkInterfaces()).flatMap(([name, list]) => list.filter((a) => a.family === 'IPv4' && !a.internal).map((a) => [name, a.address]))))",
      ]),
    );
    const bridgeOf = (key) => {
      const id = docker(['network', 'inspect', `${PREFIX}-${key}`, '--format', '{{.Id}}']);
      return `br-${id.slice(0, 12)}`;
    };
    const workerBridges = ['highlight-link', 'highlight-egress', 'highlight-scan'].map(bridgeOf);
    const onWorkerBridges = hostAddresses.filter(([name]) => workerBridges.includes(name));
    expect(
      'IPv4 addresses the Docker host holds on the three worker bridges',
      String(onWorkerBridges.length),
      '0',
    );
    const plainBridge = bridgeOf('plain-internal-net');
    const plainGateway = hostAddresses.find(([name]) => name === plainBridge)?.[1] ?? 'none';

    const scannerIps = Object.fromEntries(
      Object.entries(inspect(ids['highlight-clamav']).NetworkSettings.Networks).map(
        ([name, entry]) => [name, entry.IPAddress],
      ),
    );
    const forbidden = [
      ['redis by name', ['redis', 6379]],
      ['redis by IP', [ipsOf(ids.redis)[0], 6379]],
      ['rabbitmq by name', ['rabbitmq', 5672]],
      ['mongodb by name', ['mongodb', 27_017]],
      ['mongodb by IP', [sharedStandIn, 27_017]],
      ['clamav by IP', [sharedStandIn, 3310]],
      // The scanner's address on its own uplink network: the worker is not on that network.
      ['the scanner uplink address', [scannerIps[`${PREFIX}-highlight-scan-uplink`], 3310]],
      ['pg-live by name (only the relay may reach it)', ['pg-live', 5432]],
      ['pg-live by IP', [ipsOf(ids['pg-live'])[0], 5432]],
      ['pg-auth by name', ['pg-auth', 5432]],
      ['another Postgres by IP', [sharedStandIn, 5432]],
      ['auth-service by name', ['auth-service', 4001]],
      ['chat-service by IP', [sharedStandIn, 4002]],
      ['connector-service by IP (provider keys)', [sharedStandIn, 4003]],
      ['nginx by IP', [sharedStandIn, 443]],
      ['a scraper sidecar by IP', [ipsOf(scraperStandIn)[0], 443]],
      ['live-service on its shared-network IP', [ipsOf(ids['live-service'])[0], 4022]],
      ['cloud metadata 169.254.169.254:80', ['169.254.169.254', 80]],
      ['the internet directly 1.1.1.1:443', ['1.1.1.1', 443]],
      ['an external name', ['example.com', 443]],
      ['host.docker.internal', ['host.docker.internal', HOST_PORT]],
      ...hostAddresses
        .filter(([name]) => !workerBridges.includes(name))
        .map(([name, address]) => [`Docker host ${name} ${address}`, [address, HOST_PORT]]),
    ];
    // live-service is dual-homed: only its address on the shared network must be out of reach.
    const linkIp = inspect(ids['live-service']).NetworkSettings.Networks[`${PREFIX}-highlight-link`]
      .IPAddress;
    const sharedLiveIp = inspect(ids['live-service']).NetworkSettings.Networks[
      `${PREFIX}-claw-network`
    ].IPAddress;
    const liveRow = forbidden.find(([label]) => label.startsWith('live-service on its shared'));
    liveRow[1] = [sharedLiveIp, 4022];

    const targets = forbidden.map(([, target]) => target);
    const before = connectAll(ids['before-worker'], targets);
    const after = connectAll(ids.worker, targets);
    console.log('\n[2] BEFORE: a container where the worker used to be (claw-network)');
    let reachableBefore = 0;
    forbidden.forEach(([label], index) => {
      if (before[index] === 'CONNECTED') reachableBefore += 1;
      console.log(`  info  ${label.padEnd(66)} ${before[index]}`);
    });
    expect(
      'RED: forbidden targets the old layout could connect to (more than 15)',
      String(reachableBefore),
      /^(1[6-9]|[2-9]\d)$/u,
    );
    console.log('\n[3] AFTER: from inside the real highlight-worker container');
    forbidden.forEach(([label], index) => expect(label, after[index], /^BLOCKED/u));
    // The control: a "blocked" above counts only while the target is still there.
    const again = connectAll(ids['before-worker'], targets);
    expect(
      'CONTROL: the same targets still answer the old position afterwards',
      String(again.filter((result) => result === 'CONNECTED').length),
      String(reachableBefore),
    );

    console.log('\n[4] why the gateway options exist: plain `internal: true` without them');
    expect(
      `RED: the host bridge address (${plainGateway}) answers a plain internal network`,
      connectAll(ids['plain-internal'], [[plainGateway, HOST_PORT]])[0],
      'CONNECTED',
    );

    console.log('\n[5] what the worker must reach');
    const allowed = [
      ['highlight-clamav:3310 (the upload scanner, clamd only)', ['highlight-clamav', 3310]],
      ['live-service:4022 (worker gateway)', ['live-service', 4022]],
      ['live-service link IP', [linkIp, 4022]],
      ['highlight-db-relay:5432', ['highlight-db-relay', 5432]],
      ['highlight-egress:3128', ['highlight-egress', 3128]],
    ];
    const reached = connectAll(
      ids.worker,
      allowed.map(([, target]) => target),
    );
    allowed.forEach(([label], index) => expect(label, reached[index], 'CONNECTED'));
    const closed = connectAll(ids.worker, [
      ['highlight-db-relay', 6379],
      ['highlight-egress', 5432],
      ['live-service', 5432],
      ['highlight-clamav', 22],
      ['highlight-clamav', 5432],
    ]);
    expect(
      'no other port answers on those four',
      closed.every((result) => result.startsWith('BLOCKED')) ? 'all blocked' : closed.join(' '),
      'all blocked',
    );

    console.log(
      '\n[5b] the upload scanner: reachable only from the worker, with the one route out of the group',
    );
    // The old position and the shared network cannot see the scanner at all.
    const fromOutside = connectAll(ids['before-worker'], [
      ['highlight-clamav', 3310],
      [scannerIps[`${PREFIX}-highlight-scan`], 3310],
      [scannerIps[`${PREFIX}-highlight-scan-uplink`], 3310],
    ]);
    expect(
      'a container on the shared network reaching the scanner (name, scan IP, uplink IP)',
      fromOutside.every((result) => result.startsWith('BLOCKED'))
        ? 'all blocked'
        : fromOutside.join(' '),
      'all blocked',
    );
    const scanner = inspect(ids['highlight-clamav']);
    expect('scanner runs as', scanner.Config.User, '1000:1000');
    expect('scanner root filesystem read-only', String(scanner.HostConfig.ReadonlyRootfs), 'true');
    expect('scanner capabilities dropped', scanner.HostConfig.CapDrop.join(','), 'ALL');
    expect('scanner published ports', JSON.stringify(scanner.HostConfig.PortBindings ?? {}), '{}');
    expect('scanner memory limit', String(scanner.HostConfig.Memory), String(3 * 1024 ** 3));
    const route = docker([
      'exec',
      ids['highlight-clamav'],
      'sh',
      '-c',
      'awk \'NR>1 && $2=="00000000" {n++} END {print n+0}\' /proc/net/route',
    ]);
    expect('scanner has a default route (its own freshclam needs one)', route, '1');
    const logs = docker(['logs', ids['highlight-clamav']], { allowFailure: true });
    expect(
      'freshclam reached the signature servers from inside the scanner',
      /(updated|up-to-date)/u.test(logs) ? 'updated' : 'no update line',
      'updated',
    );
    const verdicts = runModule(ids.worker, SCAN_PROBE, null);
    expect('the worker scans a clean file through its own client', verdicts.clean, 'CLEAN');
    expect('the worker scans the standard EICAR test file', verdicts.eicar, 'INFECTED');

    console.log('\n[6] the database through the relay');
    const database = runModule(ids.worker, DATABASE_PROBE, null);
    expect(
      'restricted role connects, and is no superuser',
      database.role,
      /^OK claw_highlight_worker false$/u,
    );
    expect('restricted role on a money table', database.money, 'REFUSED 42501');
    expect('the owner role with a guessed password', database.owner, 'REFUSED 28P01');
    expect(
      'the owner role with the worker role password',
      database.ownerWithRolePassword,
      'REFUSED 28P01',
    );

    console.log('\n[7] public egress, only through highlight-egress');
    const tunnels = [
      ['example.com:443', ['example.com', 443], 'OPENED(200)'],
      ['example.com:80', ['example.com', 80], 'OPENED(200)'],
      ['cloud metadata :80', ['169.254.169.254', 80], 'REFUSED(403)'],
      ['a shared-network IP :443 (it listens)', [sharedStandIn, 443], 'REFUSED(403)'],
      ['pg-live:5432', ['pg-live', 5432], 'REFUSED(403)'],
      ['redis:443', ['redis', 443], /^REFUSED\((403|502)\)$/u],
      ['auth-service:443', ['auth-service', 443], /^REFUSED\((403|502)\)$/u],
      ['the proxy own loopback :443', ['127.0.0.1', 443], 'REFUSED(403)'],
      ['a public name that resolves to loopback', ['localtest.me', 443], 'REFUSED(403)'],
      ['example.com:22', ['example.com', 22], 'REFUSED(403)'],
      ...hostAddresses
        .filter(([name]) => !workerBridges.includes(name))
        .slice(0, 3)
        .map(([name, address]) => [`Docker host ${name} :443`, [address, 443], 'REFUSED(403)']),
    ];
    const opened = runModule(
      ids.worker,
      TUNNEL_PROBE,
      tunnels.map(([, target]) => target),
    );
    tunnels.forEach(([label, , wanted], index) => expect(label, opened[index], wanted));

    console.log('\n[8] the real tools in the worker container');
    const tools = runModule(ids.worker, TOOL_PROBE, null);
    expect(
      `yt-dlp through the worker guard, chained to the proxy (${tools.site})`,
      tools.through,
      /^exit=0 (mp4|webm)$/u,
    );
    expect('the worker guard counted the bytes', tools.bytes, 'counted');
    expect('yt-dlp asked for an inside name through the guard', tools.inside, /^exit=[1-9]/u);
    expect('yt-dlp ignoring the proxy', tools.direct, /^exit=[1-9]/u);
    expect(
      'share-link request (pinned GET) over the tunnel',
      tools.share,
      /^REDIRECT https:\/\/www\.google\.com/u,
    );

    console.log('\n[9] live-service on two networks still serves its published loopback port');
    const mapping = docker(['port', ids['live-service'], '4022/tcp']).split('\n')[0];
    expect(
      'published 127.0.0.1 port',
      await publishedHealth(
        Number(mapping.split(':').at(-1)),
        readFileSync(join(directory, 'rootCA.pem')),
      ),
      'HTTP 200',
    );
  } finally {
    docker([...project, 'down', '-v', '--remove-orphans', '--timeout', '3'], {
      allowFailure: true,
    });
    rmSync(directory, { recursive: true, force: true });
    const left = ['ps -a', 'network ls', 'volume ls']
      .map((command) =>
        docker([...command.split(' '), '--filter', `name=${PREFIX}`, '-q'], { allowFailure: true }),
      )
      .filter((output) => output !== '');
    console.log(
      `\ncleanup: ${left.length === 0 ? 'nothing left behind' : `LEFT: ${left.join(' ')}`}`,
    );
    if (left.length > 0) failures.push('cleanup left something behind');
  }
  if (failures.length > 0) {
    console.error(
      `\n${String(failures.length)} expectation(s) FAILED:\n- ${failures.join('\n- ')}`,
    );
    process.exit(1);
  }
  console.log('\nevery expectation held');
}

await main();
