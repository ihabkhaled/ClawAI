#!/usr/bin/env node
// Starts / stops the Deep research browser rig on its own ports (never the shared local stack):
//   fake API   http://127.0.0.1:3211   (fake-api.mts)
//   edge       http://127.0.0.1:3210   (edge.mjs, like nginx: /api/v1/ to the fake, the rest to the frontend)
//   frontend   http://127.0.0.1:3212   (the standalone build from build.mjs, launch key ON in that build only)
//   node rig.mjs start | stop | status
// Headless only. Ports can be moved with DR_BROWSER_API_PORT and DR_BROWSER_WEB_PORT (the build must agree on the API one).
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../../..');
const API_PORT = process.env.DR_BROWSER_API_PORT ?? '3211';
const WEB_PORT = process.env.DR_BROWSER_WEB_PORT ?? '3210';
const NEXT_PORT = process.env.DR_BROWSER_NEXT_PORT ?? '3212';
const STATE = resolve(ROOT, 'tmp/dr-browser/rig.json');
const SERVER = resolve(ROOT, 'apps/claw-frontend/.next/standalone/apps/claw-frontend/server.js');

function start() {
  if (!existsSync(SERVER)) throw new Error('no build: run build.mjs through slice:queue first');
  const api = spawn(process.execPath, [resolve(HERE, 'fake-api.mts')], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, DR_BROWSER_API_PORT: API_PORT },
  });
  const web = spawn(process.execPath, [SERVER], {
    cwd: dirname(SERVER),
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: NEXT_PORT,
      HOSTNAME: '0.0.0.0', // as in production; 127.0.0.1 makes Next treat its own locale rewrite as external and every marketing page renders English
      NODE_ENV: 'production',
      AUTH_SERVICE_URL: `http://127.0.0.1:${API_PORT}`,
      INTER_SERVICE_AUTH_TOKEN: 'browser-lane-test-token',
      // A crawlable origin, or every page is site-wide noindex. Nothing is fetched from it.
      SITE_URL: 'https://claw.example.test',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  });
  const edge = spawn(process.execPath, [resolve(HERE, 'edge.mjs'), WEB_PORT, NEXT_PORT, API_PORT], {
    detached: true,
    stdio: 'ignore',
  });
  api.unref();
  web.unref();
  edge.unref();
  mkdirSync(dirname(STATE), { recursive: true });
  writeFileSync(STATE, JSON.stringify({ api: api.pid, web: web.pid, edge: edge.pid }));
  console.log(`started: web http://127.0.0.1:${WEB_PORT}, fake api http://127.0.0.1:${API_PORT}`);
}

function stop() {
  if (!existsSync(STATE)) return console.log('not started');
  for (const pid of Object.values(JSON.parse(readFileSync(STATE, 'utf8')))) {
    try {
      process.kill(pid);
    } catch {
      /* already gone */
    }
  }
  rmSync(STATE);
  console.log('stopped');
}

const command = process.argv[2];
if (command === 'start') start();
else if (command === 'stop') stop();
else if (command === 'status')
  console.log(existsSync(STATE) ? readFileSync(STATE, 'utf8') : 'not started');
else console.log('usage: rig.mjs start|stop|status');
