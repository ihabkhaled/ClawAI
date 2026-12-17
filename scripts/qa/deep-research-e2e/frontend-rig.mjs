#!/usr/bin/env node
// A PRODUCTION build of the frontend for browser tests, beside the dev stack (whose frontend container never finishes
// compiling over the slow file share). Same origin rules as the real site, so sign-in works:
//   https://claw.local:3100   this rig: TLS with the local certificate, then
//     /api/*  -> the local gateway (https://127.0.0.1, Host claw.local)      [the real services, real data]
//     /*      -> the Next production server on 127.0.0.1:3101
//   node frontend-rig.mjs build     `next build` of THIS worktree (heavy: run through `npm run slice:queue --`)
//   node frontend-rig.mjs start     start the Next server and the proxy (background-friendly, prints the URL)
//   node frontend-rig.mjs stop | status
// Headless only: nothing here opens a window. The browser must be told to trust the local CA (ignoreHTTPSErrors).
// Not proxied: WebSocket upgrades (the chat stream uses server-sent events, which pass).
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './lib/util.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const WORKTREE = resolve(HERE, '../../..');
const APP = resolve(WORKTREE, 'apps/claw-frontend');
const PORT = Number(env('DR_E2E_RIG_PORT', '3100'));
const NEXT_PORT = Number(env('DR_E2E_NEXT_PORT', '3101'));
const GATEWAY = env('DR_E2E_GATEWAY', 'https://127.0.0.1');
const CERT_DIR = env('DR_E2E_TLS_DIR', 'D:/Freelance/Claw/certs');
const STATE = resolve(WORKTREE, 'tmp/dr-e2e/rig.json');

function build() {
  const result = spawnSync('npx', ['next', 'build'], {
    cwd: APP,
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      NEXT_PUBLIC_API_URL: '',
      NEXT_TELEMETRY_DISABLED: '1',
      NODE_OPTIONS: '--max-old-space-size=6144',
      CLAW_DEV_API_PROXY_TARGET: '',
    },
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
  const standalone = resolve(APP, '.next/standalone/apps/claw-frontend');
  if (!existsSync(standalone)) throw new Error('next build made no standalone output');
  cpSync(resolve(APP, '.next/static'), resolve(standalone, '.next/static'), { recursive: true });
  if (existsSync(resolve(APP, 'public')))
    cpSync(resolve(APP, 'public'), resolve(standalone, 'public'), { recursive: true });
  console.log('built: standalone server ready');
}

function proxy(ca) {
  const agent = new https.Agent({ ca, keepAlive: true, servername: 'claw.local' });
  const toNext = (req, res) => {
    const up = http.request(
      {
        host: '127.0.0.1',
        port: NEXT_PORT,
        method: req.method,
        path: req.url,
        headers: req.headers,
      },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on('error', () => {
      res.writeHead(502);
      res.end('next server is not up');
    });
    req.pipe(up);
  };
  const toGateway = (req, res) => {
    const headers = { ...req.headers, host: 'claw.local' };
    const up = https.request(
      {
        host: new URL(GATEWAY).hostname,
        port: Number(new URL(GATEWAY).port || 443),
        method: req.method,
        path: req.url,
        headers,
        agent,
      },
      (r) => {
        res.writeHead(r.statusCode ?? 502, r.headers);
        r.pipe(res);
      },
    );
    up.on('error', () => {
      res.writeHead(502);
      res.end('gateway is not reachable');
    });
    req.pipe(up);
  };
  return (req, res) => (req.url?.startsWith('/api/') ? toGateway(req, res) : toNext(req, res));
}

function start() {
  const server = resolve(APP, '.next/standalone/apps/claw-frontend/server.js');
  if (!existsSync(server)) throw new Error('no build: run `node frontend-rig.mjs build` first');
  const next = spawn(process.execPath, [server], {
    cwd: dirname(server),
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, PORT: String(NEXT_PORT), HOSTNAME: '127.0.0.1', NODE_ENV: 'production' },
  });
  next.unref();
  const rig = spawn(process.execPath, [fileURLToPath(import.meta.url), 'serve'], {
    detached: true,
    stdio: 'ignore',
  });
  rig.unref();
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ next: next.pid, rig: rig.pid, port: PORT }));
  console.log(
    `started: https://claw.local:${PORT} (next pid ${next.pid}, proxy pid ${rig.pid}); stop with: node frontend-rig.mjs stop`,
  );
}

function serve() {
  const ca = readFileSync(resolve(CERT_DIR, 'rootCA.pem'));
  https
    .createServer(
      {
        cert: readFileSync(resolve(CERT_DIR, 'claw.crt')),
        key: readFileSync(resolve(CERT_DIR, 'claw.key')),
      },
      proxy(ca),
    )
    .listen(PORT, '127.0.0.1');
}

function stop() {
  if (!existsSync(STATE)) return console.log('not started');
  const { next, rig } = JSON.parse(readFileSync(STATE, 'utf8'));
  for (const pid of [next, rig]) {
    try {
      process.kill(pid);
    } catch {
      /* already gone */
    }
  }
  rmSync(STATE);
  return console.log('stopped');
}

async function status() {
  try {
    const res = await fetch(`http://127.0.0.1:${NEXT_PORT}/`, {
      signal: AbortSignal.timeout(5000),
      redirect: 'manual',
    });
    console.log(`next server: HTTP ${res.status}`);
  } catch (error) {
    console.log(`next server: down (${error.message})`);
  }
  console.log(existsSync(STATE) ? readFileSync(STATE, 'utf8') : 'no state file');
}

const [command] = process.argv.slice(2);
if (command === 'build') build();
else if (command === 'start') start();
else if (command === 'serve') serve();
else if (command === 'stop') stop();
else if (command === 'status') await status();
else {
  console.log('usage: frontend-rig.mjs build | start | stop | status');
  process.exitCode = 2;
}
