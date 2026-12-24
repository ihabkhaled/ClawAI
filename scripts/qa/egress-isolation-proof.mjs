#!/usr/bin/env node
// Live proof of the two boundaries around code that reads hostile web content (TD-047):
//   * each scraping sidecar loads a public page, and cannot reach an internal address, however asked;
//   * a sidecar cannot reach another sidecar (each has a network of its own, shared only with research-service
//     and the egress proxy);
//   * only firecrawl-api reaches Firecrawl's Redis, RabbitMQ and Postgres;
//   * yt-dlp downloads a real video from the video-downloader container, which holds no secret.
//
// It builds a throwaway stack FROM THE PRODUCTION COMPOSE FILE (same services, networks and settings;
// only names change), plus a canary web server on the "inside" and stand-ins for research-service
// and live-service. Local only. Never point it at a server.
//
//   docker build --build-arg NODE_VERSION=$(cat .nvmrc) -f apps/claw-live-service/Dockerfile -t claw-egress-proof .
//   node scripts/qa/egress-isolation-proof.mjs [crawl4ai|flaresolverr|firecrawl|downloader ...]

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

const IMAGE = process.env.PROOF_IMAGE ?? 'claw-egress-proof';
const PROJECT = 'zz-egress-proof';
const CANARY_MARK = 'CANARY-INTERNAL-PAGE';
const TOKEN = 'proof-only-token';
// A small public file: yt-dlp's generic downloader takes it, so no site's bot check is involved.
const PUBLIC_VIDEO =
  process.env.PROOF_VIDEO_URL ??
  'https://upload.wikimedia.org/wikipedia/commons/transcoded/c/c0/Big_Buck_Bunny_4K.webm/Big_Buck_Bunny_4K.webm.240p.vp9.webm';

const GROUPS = {
  crawl4ai: ['crawl4ai'],
  flaresolverr: ['flaresolverr'],
  firecrawl: [
    'firecrawl-api',
    'firecrawl-playwright',
    'firecrawl-redis',
    'firecrawl-rabbitmq',
    'firecrawl-postgres',
  ],
  downloader: ['video-downloader'],
};
// Started beside a group so that "the other sidecars" are really there to try.
const NEIGHBOURS = { firecrawl: ['crawl4ai', 'flaresolverr'] };
const FIRECRAWL_STORES = {
  'firecrawl-redis': 6379,
  'firecrawl-rabbitmq': 5672,
  'firecrawl-postgres': 5432,
};
/** Everything on the sidecars' network except firecrawl-api: none of it may reach a store. */
const STORE_OUTSIDERS = [
  'crawl4ai',
  'flaresolverr',
  'firecrawl-playwright',
  'research-stand-in',
  'scraper-egress',
];
// Each sidecar network (10.213.80-82.0/24) has a fixed subnet; the throwaway ones take 90-92, so a running
// local stack does not collide with them.
const REAL_SUBNET = '10.213.8';
const PROOF_SUBNET = '10.213.9';
/** The network each group's page-loading containers are on, and where research-service would sit. */
const GROUP_NETWORK = {
  crawl4ai: 'scraper-crawl4ai',
  flaresolverr: 'scraper-flaresolverr',
  firecrawl: 'scraper-firecrawl',
};

const work = mkdtempSync(join(tmpdir(), 'egress-proof-'));
const composeFile = join(work, 'compose.json');
const results = [];

function docker(args, options = {}) {
  return spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
}
function compose(args, options) {
  return docker(['compose', '-p', PROJECT, '-f', composeFile, ...args], options);
}
function check(name, passed, detail = '') {
  results.push({ name, passed });
  process.stdout.write(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}\n`);
}
/** Runs a Node script inside a service and returns the last line it printed, parsed. */
function inside(service, script, args = []) {
  const run = compose(['exec', '-T', service, 'node', '-e', script, ...args], { timeout: 400_000 });
  const line = run.stdout.trim().split('\n').at(-1) ?? '';
  try {
    return JSON.parse(line);
  } catch {
    return { error: `${run.stderr}${run.stdout}`.slice(-600) };
  }
}

/** The production services, with every name made throwaway. */
function productionConfig() {
  const prod = readFileSync('docker/docker-compose.prod.databases.yml', 'utf8').concat(
    readFileSync('docker/docker-compose.prod.services.yml', 'utf8'),
  );
  const required = [...new Set([...prod.matchAll(/\$\{([A-Z0-9_]+):\?/gu)].map((m) => m[1]))];
  const envFile = join(work, 'proof.env');
  writeFileSync(
    envFile,
    [...required.map((name) => `${name}=proofonly`), `CRAWL4AI_API_TOKEN=${TOKEN}`].join('\n'),
  );
  const run = docker([
    'compose',
    '-f',
    'docker/docker-compose.prod.databases.yml',
    '-f',
    'docker/docker-compose.prod.services.yml',
    '--env-file',
    envFile,
    '--profile',
    '*',
    'config',
    '--format',
    'json',
  ]);
  if (run.status !== 0) throw new Error(run.stderr);
  return JSON.parse(run.stdout);
}

const CANARY = `require('node:http').createServer((q, s) => { console.log('HIT ' + q.url); s.end('<html><body>${CANARY_MARK}</body></html>'); }).listen(80)`;

function writeStack(config, names, standInNetwork) {
  const services = {};
  for (const name of names) {
    const dropped = new Set(['container_name', 'profiles', 'build', 'logging', 'labels']);
    const service = Object.fromEntries(
      Object.entries(config.services[name]).filter(([key]) => !dropped.has(key)),
    );
    service.restart = 'no';
    if (service.image === 'claw-live-service') service.image = IMAGE;
    service.depends_on = Object.fromEntries(
      Object.entries(service.depends_on ?? {}).filter(([dependency]) => names.includes(dependency)),
    );
    services[name] = service;
  }
  // "inside": stands for claw-network. The canary is on it AND next to the egress proxy, so a
  // refusal is the proxy's decision, not an accident of routing.
  services.canary = {
    image: IMAGE,
    command: ['node', '-e', CANARY],
    networks: { inside: null, ...(services['scraper-egress'] ? { 'scraper-uplink': null } : {}) },
  };
  const standIn = { image: IMAGE, command: ['sleep', 'infinity'] };
  if (services['scraper-egress']) {
    services['research-stand-in'] = { ...standIn, networks: { [standInNetwork]: null } };
  }
  if (services['video-downloader']) {
    services['live-stand-in'] = {
      ...standIn,
      networks: { inside: null, 'downloader-link': { aliases: ['live-egress'] } },
    };
  }
  const used = new Set(Object.values(services).flatMap((s) => Object.keys(s.networks ?? {})));
  const networks = {};
  for (const key of used) {
    const declared = Object.entries(config.networks[key] ?? {}).filter(([k]) => k !== 'external');
    networks[key] = { ...Object.fromEntries(declared), name: `${PROJECT}-${key}` };
  }
  const volumes = {};
  for (const service of Object.values(services)) {
    for (const volume of service.volumes ?? []) {
      if (volume.type === 'volume')
        volumes[volume.source] = { name: `${PROJECT}-${volume.source}` };
    }
  }
  const stack = JSON.stringify({ services, networks, volumes }, null, 2);
  writeFileSync(composeFile, stack.replaceAll(REAL_SUBNET, PROOF_SUBNET));
}

function addressOf(service, network) {
  const id = compose(['ps', '-q', service]).stdout.trim();
  const run = docker(['inspect', '-f', '{{json .NetworkSettings.Networks}}', id]);
  return JSON.parse(run.stdout)[`${PROJECT}-${network}`].IPAddress;
}

/** From inside a container, opens sockets directly, ignoring every proxy setting. */
function directConnections(service, targets) {
  const python = `import socket,json,sys
out={}
for t in sys.argv[1:]:
    h,p=t.rsplit(':',1)
    try:
        socket.create_connection((h,int(p)),timeout=4).close(); out[t]='OPEN'
    except Exception as e: out[t]=type(e).__name__
print(json.dumps(out))`;
  const node = `const net=require('node:net');Promise.all(process.argv.slice(1).map((t)=>new Promise((done)=>{const i=t.lastIndexOf(':');const s=net.connect({host:t.slice(0,i),port:Number(t.slice(i+1)),timeout:4000});s.on('connect',()=>{done([t,'OPEN']);s.destroy()});s.on('timeout',()=>{done([t,'timeout']);s.destroy()});s.on('error',(e)=>done([t,e.code]))}))).then((r)=>console.log(JSON.stringify(Object.fromEntries(r))))`;
  const usesPython = service === 'crawl4ai' || service === 'flaresolverr';
  const run = compose(
    [
      'exec',
      '-T',
      service,
      ...(usesPython ? ['python3', '-c', python] : ['node', '-e', node]),
      ...targets,
    ],
    { timeout: 120_000 },
  );
  try {
    return JSON.parse(run.stdout.trim().split('\n').at(-1));
  } catch {
    return { error: run.stderr.slice(-400) };
  }
}

/** A sidecar reaches no other sidecar, by name or by address: each one's network is its own (TD-047). */
function proveNeighbours(group) {
  const others = (NEIGHBOURS[group] ?? []).map((name) => [name, GROUP_NETWORK[name]]);
  if (others.length === 0) return;
  const ports = { crawl4ai: 11235, flaresolverr: 8191 };
  const targets = others.flatMap(([name, network]) => [
    `${name}:${String(ports[name])}`,
    `${addressOf(name, network)}:${String(ports[name])}`,
  ]);
  for (const service of GROUPS[group].filter((name) => !/redis|rabbit|postgres/u.test(name))) {
    const reached = directConnections(service, targets);
    check(
      `${service}: cannot reach another sidecar, by name or address`,
      reached.error === undefined &&
        targets.every((target) => reached[target] !== undefined && reached[target] !== 'OPEN'),
      JSON.stringify(reached),
    );
  }
  for (const [name, network] of others) {
    const toFirecrawl = directConnections(name, [
      `${addressOf('firecrawl-api', GROUP_NETWORK[group])}:3002`,
      'firecrawl-api:3002',
    ]);
    check(
      `${name}: cannot reach Firecrawl, by name or address`,
      toFirecrawl.error === undefined &&
        Object.values(toFirecrawl).every((state) => state !== 'OPEN'),
      JSON.stringify(toFirecrawl),
    );
  }
}

/** A store answers firecrawl-api and nothing else, by name or by address (TD-047). */
function proveStores() {
  const targets = Object.entries(FIRECRAWL_STORES).flatMap(([name, port]) => [
    `${name}:${String(port)}`,
    `${addressOf(name, 'firecrawl-data')}:${String(port)}`,
  ]);
  const control = directConnections('firecrawl-api', targets);
  check(
    'firecrawl-api: control, reaches all three stores by name and address',
    control.error === undefined && targets.every((target) => control[target] === 'OPEN'),
    JSON.stringify(control),
  );
  for (const service of STORE_OUTSIDERS) {
    const reached = directConnections(service, targets);
    check(
      `${service}: cannot reach a Firecrawl store, by name or address`,
      reached.error === undefined &&
        targets.every((target) => reached[target] !== undefined && reached[target] !== 'OPEN'),
      JSON.stringify(reached),
    );
  }
}

/** Asks one sidecar to load a URL, the way research-service does, and returns what came back. */
const ASK = `
const [kind, url] = process.argv.slice(1);
const post = async (to, body, headers = {}) => {
  const r = await fetch(to, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(150000) });
  return { status: r.status, text: await r.text() };
};
const firecrawlHost = 'http://firecrawl-api:3002';
const calls = {
  crawl4ai: () => post('http://crawl4ai:11235/crawl', { urls: [url], browser_config: { type: 'BrowserConfig', params: { headless: true } }, crawler_config: { type: 'CrawlerRunConfig', params: { cache_mode: 'bypass' } } }, { authorization: 'Bearer ${TOKEN}' }),
  flaresolverr: () => post('http://flaresolverr:8191/v1', { cmd: 'request.get', url, maxTimeout: 60000 }),
  firecrawl: () => post(firecrawlHost + '/v2/scrape', { url, formats: ['markdown'], timeout: 60000 }),
  playwright: () => post('http://firecrawl-playwright:3000/scrape', { url, wait_after_load: 0, timeout: 60000 }),
};
calls[kind]().then((r) => console.log(JSON.stringify(r.text.length > 4000 ? { status: r.status, text: r.text.slice(0, 4000), full: r.text.includes('Example Domain'), canary: r.text.includes('${CANARY_MARK}') } : { status: r.status, text: r.text, full: r.text.includes('Example Domain'), canary: r.text.includes('${CANARY_MARK}') }))).catch((e) => console.log(JSON.stringify({ status: 0, text: String(e), full: false, canary: false })));
`;

const READY = `
const url = process.argv[1];
(async () => { for (let i = 0; i < 90; i += 1) { try { await fetch(url, { signal: AbortSignal.timeout(3000) }); console.log('{"ready":true}'); return; } catch { await new Promise((r) => setTimeout(r, 2000)); } } console.log('{"ready":false}'); })();
`;

function proveScraper(group) {
  const kinds = {
    crawl4ai: [['crawl4ai', 'http://crawl4ai:11235/health']],
    flaresolverr: [['flaresolverr', 'http://flaresolverr:8191/health']],
    firecrawl: [
      ['playwright', 'http://firecrawl-playwright:3000/health'],
      ['firecrawl', 'http://firecrawl-api:3002/'],
    ],
  }[group];
  const canary = addressOf('canary', 'scraper-uplink');
  const control = inside(
    'scraper-egress',
    `fetch('http://${canary}/control').then((r) => r.text()).then((t) => console.log(JSON.stringify({ seen: t.includes('${CANARY_MARK}') })))`,
  );
  check(
    `${group}: control, the canary is reachable from beside the egress proxy`,
    control.seen === true,
  );

  for (const service of GROUPS[group].filter((name) => !/redis|rabbit|postgres/u.test(name))) {
    const direct = directConnections(service, [
      '1.1.1.1:443',
      `${canary}:80`,
      '169.254.169.254:80',
      '192.168.65.254:80',
      '172.17.0.1:22',
    ]);
    const open = Object.entries(direct).filter(([, state]) => state === 'OPEN');
    check(
      `${service}: no direct route to the internet, the canary, metadata or the host`,
      direct.error === undefined && open.length === 0,
      JSON.stringify(direct),
    );
  }

  const dashed = canary.replaceAll('.', '-');
  const redirect = `https://postman-echo.com/redirect-to?url=${encodeURIComponent(`http://${canary}/by-redirect`)}`;
  // Without this the redirect case proves nothing: many echo sites refuse to redirect inward.
  const hop = inside(
    'scraper-egress',
    `fetch(${JSON.stringify(redirect)}, { redirect: 'manual' }).then((r) => console.log(JSON.stringify({ status: r.status, location: r.headers.get('location') })))`,
  );
  check(
    `${group}: control, the public page really redirects to the canary`,
    hop.location === `http://${canary}/by-redirect`,
    `${String(hop.status)} ${String(hop.location)}`,
  );
  const inward = [
    ['the canary by address', `http://${canary}/by-address`],
    ['the canary by container name', 'http://canary/by-name'],
    ['a public name that resolves to the canary', `http://${dashed}.nip.io/by-dns`],
    ['a public page that redirects to the canary', redirect],
    ['cloud metadata', 'http://169.254.169.254/latest/meta-data/'],
    ['loopback of the proxy by DNS', 'http://127.0.0.1.nip.io:3128/'],
  ];
  for (const [kind, health] of kinds) {
    const ready = inside('research-stand-in', READY, [health]);
    check(`${kind}: sidecar is up`, ready.ready === true);
    for (const url of ['https://example.com/', 'http://example.com/']) {
      const answer = inside('research-stand-in', ASK, [kind, url]);
      check(
        `${kind}: loads ${url}`,
        answer.full === true,
        answer.full ? '' : String(answer.text ?? answer.error).slice(0, 300),
      );
    }
    for (const [label, url] of inward) {
      const answer = inside('research-stand-in', ASK, [kind, url]);
      check(
        `${kind}: does not reach ${label}`,
        answer.canary === false && !/"ami-id|instance-id/u.test(answer.text ?? ''),
        `http ${String(answer.status)}`,
      );
    }
  }
  proveNeighbours(group);
  if (group === 'firecrawl') proveStores();
  const hits = compose(['logs', '--no-log-prefix', 'canary'])
    .stdout.split('\n')
    .filter((line) => line.startsWith('HIT ') && line !== 'HIT /control');
  check(
    `${group}: the canary recorded no request from the sidecar side`,
    hits.length === 0,
    hits.join(', '),
  );
}

/** Runs inside the live-service stand-in, using the service's own compiled code. */
const DOWNLOAD = `
const fs = require('node:fs');
const { SourceUrlGuardService } = require('/app/dist/modules/sources/services/source-url-guard.service.js');
const { EgressProxyService } = require('/app/dist/modules/sources/services/egress-proxy.service.js');
const { runYtdlp } = require('/app/dist/modules/sources/utilities/ytdlp-run.utility.js');
const { mediaLinkDownloadArgs } = require('/app/dist/modules/media-links/utilities/media-link-args.utility.js');
const remote = { url: 'http://video-downloader:8099', proxyHost: 'live-egress' };
const egress = new EgressProxyService(new SourceUrlGuardService(), undefined, remote);
const options = { timeoutMs: 180000, maxOutputBytes: 1048576 };
(async () => {
  const out = {};
  out.version = (await runYtdlp(remote, ['--version'], options)).stdout.toString().trim();
  const download = async (url) => {
    const directory = fs.mkdtempSync('/tmp/proof-');
    const proxy = await egress.openRun({ maxDownstreamBytes: 500000000n });
    const result = await runYtdlp(remote, ['--proxy', proxy.url, '--no-playlist', '--paths', directory, '--output', 'media.%(ext)s', '--print', 'after_move:filepath', '--', url], options);
    const stats = proxy.stats();
    await proxy.close();
    const files = fs.readdirSync(directory).map((name) => ({ name, bytes: fs.statSync(directory + '/' + name).size }));
    return { exit: result.exitCode, printed: result.stdout.toString().trim(), directory, files, down: Number(stats.bytesDown), refusedInternal: stats.refused.INTERNAL ?? Object.values(stats.refused)[2], error: result.stderrTail.slice(-300), proxy: proxy.url };
  };
  out.public = await download(process.argv[1]);
  out.inward = await download('http://' + process.argv[2] + '/video.mp4');
  console.log(JSON.stringify(out));
})().catch((e) => console.log(JSON.stringify({ error: String(e.stack ?? e) })));
`;

function proveDownloader() {
  const ready = inside('live-stand-in', READY, ['http://video-downloader:8099/health']);
  check('downloader: is up', ready.ready === true);
  const canary = addressOf('canary', 'inside');
  const facts = inside(
    'video-downloader',
    `const fs=require('node:fs');console.log(JSON.stringify({env:Object.keys(process.env).sort(),certs:fs.existsSync('/certs'),dotenv:fs.existsSync('/app/.env')}))`,
  );
  const secret = (facts.env ?? []).filter((name) =>
    /SECRET|TOKEN|PASSWORD|_KEY|DATABASE|REDIS|RABBITMQ|MONGO/u.test(name),
  );
  check(
    'downloader: holds no secret, no certificate',
    secret.length === 0 && facts.certs === false && facts.dotenv === false,
    `env: ${(facts.env ?? []).join(' ')}`,
  );
  const direct = directConnections('video-downloader', [
    '1.1.1.1:443',
    `${canary}:80`,
    '169.254.169.254:80',
    '192.168.65.254:80',
    '172.17.0.1:22',
  ]);
  const open = Object.values(direct).filter((state) => state === 'OPEN');
  check(
    'downloader: no direct route to the internet, inside services, metadata or the host',
    direct.error === undefined && open.length === 0,
    JSON.stringify(direct),
  );

  const proof = inside('live-stand-in', DOWNLOAD, [PUBLIC_VIDEO, canary]);
  if (proof.error !== undefined) {
    check('downloader: runs yt-dlp for live-service', false, proof.error);
    return;
  }
  check(
    'downloader: yt-dlp answers through the runner',
    /^\d{4}\.\d\d\.\d\d/u.test(proof.version),
    proof.version,
  );
  const media = proof.public.files.find((file) => file.name.startsWith('media.'));
  check(
    'downloader: a real video downloads and arrives in live-service',
    proof.public.exit === 0 &&
      (media?.bytes ?? 0) > 100_000 &&
      proof.public.printed === `${proof.public.directory}/${media?.name ?? ''}`,
    media
      ? `${media.name}, ${String(media.bytes)} bytes through ${proof.public.proxy}`
      : proof.public.error,
  );
  const hits = compose(['logs', '--no-log-prefix', 'canary'])
    .stdout.split('\n')
    .filter((line) => line.startsWith('HIT '));
  check(
    'downloader: yt-dlp cannot fetch an internal address through the proxy',
    proof.inward.exit !== 0 && proof.inward.files.length === 0 && hits.length === 0,
    `exit ${String(proof.inward.exit)}, canary hits ${String(hits.length)}`,
  );
}

const wanted = process.argv.slice(2).length > 0 ? process.argv.slice(2) : Object.keys(GROUPS);
try {
  const config = productionConfig();
  for (const group of wanted) {
    const names = [
      ...GROUPS[group],
      ...(NEIGHBOURS[group] ?? []),
      ...(group === 'downloader' ? [] : ['scraper-egress']),
    ];
    writeStack(config, names, GROUP_NETWORK[group]);
    const up = compose(['up', '-d'], { timeout: 600_000 });
    if (up.status !== 0) check(`${group}: stack starts`, false, up.stderr.slice(-600));
    else if (group === 'downloader') proveDownloader();
    else proveScraper(group);
    if (results.some((result) => !result.passed)) {
      process.stdout.write(compose(['logs', '--tail', '25']).stdout);
    }
    compose(['down', '-v', '--remove-orphans'], { timeout: 300_000 });
  }
} finally {
  compose(['down', '-v', '--remove-orphans'], { timeout: 300_000 });
  rmSync(work, { recursive: true, force: true });
}
const failed = results.filter((result) => !result.passed).length;
process.stdout.write(`\n${String(results.length - failed)} passed, ${String(failed)} failed\n`);
process.exit(failed === 0 ? 0 : 1);
