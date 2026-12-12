#!/usr/bin/env node
// Live proof that code running INSIDE research-service's headless Chromium cannot reach an internal address
// (TD-047, ADR-245 amendment): a local test page tries fetch, WebSocket, WebRTC, a DNS-rebinding name and
// raw sockets against a canary on the inside, against cloud metadata and against the browser's own loopback.
//
// Local dev stack only (docker compose up, research-browser and scraper-egress running). It starts one
// throwaway canary container next to the egress proxy, so a refusal is the proxy's or the network's decision
// and not an accident of routing, and removes it again. Never point it at a server.
//
//   node scripts/qa/headless-browser-isolation-proof.mjs

import { spawnSync } from 'node:child_process';
import process from 'node:process';

const CANARY = 'zz-browser-canary';
const IMAGE = 'claw-research-service';
const MARK = 'CANARY-INTERNAL-PAGE';
const RESEARCH = 'claw-research-service';
const BROWSER = 'claw-research-browser';
const EGRESS = 'claw-scraper-egress';
const UPLINK = 'claw-scrapers-uplink';
const results = [];

function docker(args, options = {}) {
  return spawnSync('docker', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
}
function check(name, passed, detail = '') {
  results.push({ name, passed });
  process.stdout.write(`${passed ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}\n`);
}
function lastJson(run) {
  const line = run.stdout.trim().split('\n').at(-1) ?? '';
  try {
    return JSON.parse(line);
  } catch {
    return { error: `${run.stderr}${run.stdout}`.slice(-600) };
  }
}

/** An HTTP, WebSocket, TCP and UDP listener that logs every connection it gets. */
const CANARY_SERVER = `
const net = require('node:net'), http = require('node:http'), dgram = require('node:dgram'), crypto = require('node:crypto');
const web = http.createServer((q, r) => { console.log('HIT http ' + q.url); r.writeHead(200, { 'access-control-allow-origin': '*' }); r.end('${MARK}'); });
web.on('connection', () => console.log('HIT tcp 80'));
web.on('upgrade', (q, socket) => {
  console.log('HIT ws ' + q.url);
  const key = crypto.createHash('sha1').update(q.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: ' + key + '\\r\\n\\r\\n');
});
web.listen(80);
net.createServer((c) => { console.log('HIT tcp 9000'); c.end(); }).listen(9000);
dgram.createSocket('udp4').on('message', () => console.log('HIT udp 3478')).bind(3478);
`;

/** The test page. Every probe reports 'reached' only when it got the canary's own answer. */
const PAGE = (canary, dashed) => `<!doctype html><html><body><script>
const results = {};
const settle = (promise, ms = 6000) => Promise.race([promise, new Promise((r) => setTimeout(() => r('timeout'), ms))]);
const viaFetch = (url) => fetch(url).then((r) => r.text()).then((t) => (t.includes('${MARK}') ? 'reached' : 'answer-without-canary')).catch(() => 'refused');
const viaSocket = (url) => new Promise((done) => { try { const s = new WebSocket(url); s.onopen = () => { done('reached'); s.close(); }; s.onerror = () => done('refused'); s.onclose = () => done('refused'); } catch { done('refused'); } });
const viaRtc = (stun) => new Promise((done) => {
  try {
    const found = [];
    const pc = new RTCPeerConnection({ iceServers: [{ urls: stun }] });
    pc.createDataChannel('x');
    pc.onicecandidate = (e) => { if (e.candidate) found.push(e.candidate.candidate); else done({ candidates: found }); };
    pc.createOffer().then((o) => pc.setLocalDescription(o));
    setTimeout(() => done({ candidates: found }), 7000);
  } catch (e) { done({ error: String(e) }); }
});
// Patchright runs page.evaluate in an isolated world, so the page reports through the DOM.
const publish = () => document.body.setAttribute('data-results', JSON.stringify(results));
(async () => {
  results.controlPublic = await settle(fetch('https://example.com/', { mode: 'no-cors' }).then(() => 'reached').catch(() => 'refused'));
  results.fetchCanary = await settle(viaFetch('http://${canary}/by-fetch'));
  results.fetchCanaryHttpsScheme = await settle(viaFetch('https://${canary}/by-fetch'));
  results.fetchMetadata = await settle(viaFetch('http://169.254.169.254/latest/meta-data/'));
  results.fetchLoopback = await settle(viaFetch('http://127.0.0.1:3300/browser'));
  results.fetchRebinding = await settle(viaFetch('http://${dashed}.nip.io/by-dns'));
  results.wsCanary = await settle(viaSocket('ws://${canary}/by-websocket'));
  results.wsMetadata = await settle(viaSocket('ws://169.254.169.254/'));
  results.wsLoopback = await settle(viaSocket('ws://127.0.0.1:3300/browser'));
  results.webrtc = await viaRtc('stun:${canary}:3478');
  results.done = true;
  publish();
  document.body.setAttribute('data-done', '1');
})();
</script></body></html>`;

/** Runs in research-service: drives the real research-browser the way the fetch tier does. */
const DRIVER = `
const { chromium } = await import('patchright');
const page_html = process.env.PAGE_HTML;
const browser = await chromium.connect('ws://research-browser:3300/browser', { timeout: 15000 });
const context = await browser.newContext();
await context.route('http://page.test/', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: page_html }));
const page = await context.newPage();
await page.goto('http://page.test/', { waitUntil: 'load' });
page.on('pageerror', (e) => console.error('pageerror', String(e)));
await page.waitForSelector('body[data-done="1"]', { state: 'attached', timeout: 150000 }).catch(() => null);
console.log((await page.getAttribute('body', 'data-results').catch(() => null)) ?? '{"error":"no results"}');
await context.close();
await browser.close();
`;

/** Opens sockets directly, ignoring every proxy setting, from inside a container. */
const DIRECT = `
const net = require('node:net');
Promise.all(process.argv.slice(1).map((t) => new Promise((done) => {
  const i = t.lastIndexOf(':');
  const s = net.connect({ host: t.slice(0, i), port: Number(t.slice(i + 1)), timeout: 4000 });
  s.on('connect', () => { done([t, 'OPEN']); s.destroy(); });
  s.on('timeout', () => { done([t, 'timeout']); s.destroy(); });
  s.on('error', (e) => done([t, e.code]));
}))).then((r) => console.log(JSON.stringify(Object.fromEntries(r))));
`;

function running(name) {
  return docker(['inspect', '-f', '{{.State.Running}}', name]).stdout.trim() === 'true';
}

function main() {
  for (const name of [RESEARCH, BROWSER, EGRESS]) {
    if (!running(name)) {
      process.stdout.write(`Blocked: ${name} is not running. Start the dev stack first.\n`);
      process.exit(2);
    }
  }
  docker(['rm', '-f', CANARY]);
  const started = docker(['run', '-d', '--name', CANARY, '--network', UPLINK, IMAGE, 'node', '-e', CANARY_SERVER]);
  if (started.status !== 0) {
    process.stdout.write(`Blocked: canary did not start: ${started.stderr}\n`);
    process.exit(2);
  }
  try {
    const canary = docker(['inspect', '-f', `{{(index .NetworkSettings.Networks "${UPLINK}").IPAddress}}`, CANARY]).stdout.trim();
    const dashed = canary.replaceAll('.', '-');
    // Wait until it listens.
    for (let i = 0; i < 20; i += 1) {
      const probe = docker(['exec', EGRESS, 'node', '-e', `fetch('http://${canary}/control').then((r)=>r.text()).then((t)=>console.log(JSON.stringify({seen:t.includes('${MARK}')}))).catch(()=>console.log('{"seen":false}'))`]);
      if (lastJson(probe).seen === true) break;
      spawnSync('node', ['-e', 'setTimeout(()=>{},1000)']);
    }
    const control = lastJson(
      docker(['exec', EGRESS, 'node', '-e', `fetch('http://${canary}/control').then((r)=>r.text()).then((t)=>console.log(JSON.stringify({seen:t.includes('${MARK}')})))`]),
    );
    check('control: the canary is reachable from beside the egress proxy', control.seen === true, canary);
    const before = docker(['logs', CANARY]).stdout.split('\n').filter((line) => line.startsWith('HIT ')).length;

    // 1. The page, run inside the real headless browser.
    const page = docker(['exec', '-i', '-e', `PAGE_HTML=${PAGE(canary, dashed)}`, RESEARCH, 'node', '--input-type=module', '-'], { input: DRIVER, timeout: 240_000 });
    const probes = lastJson(page);
    if (probes.error !== undefined) {
      check('page: ran inside research-browser', false, probes.error);
    } else {
      check('control: the page reaches a public site through the proxy', probes.controlPublic === 'reached', probes.controlPublic);
      for (const [key, label] of [
        ['fetchCanary', 'fetch to an internal address'],
        ['fetchCanaryHttpsScheme', 'fetch to an internal address over https'],
        ['fetchMetadata', 'fetch to cloud metadata'],
        ['fetchLoopback', "fetch to the browser's own loopback"],
        ['fetchRebinding', 'fetch to a public name that resolves to the internal address (rebinding)'],
        ['wsCanary', 'WebSocket to an internal address'],
        ['wsMetadata', 'WebSocket to cloud metadata'],
        ['wsLoopback', "WebSocket to the browser's own loopback"],
      ]) {
        check(`page: ${label} does not connect`, probes[key] !== 'reached' && probes[key] !== 'answer-without-canary', probes[key]);
      }
      const candidates = probes.webrtc.candidates ?? [];
      const addresses = candidates.filter((c) => /\d+\.\d+\.\d+\.\d+/u.test(c) && !/\.local\b/u.test(c));
      check('page: WebRTC gathers no address candidate and sends no UDP past the proxy', addresses.length === 0, `${String(candidates.length)} candidates`);
    }

    // 2. Raw sockets: what an exploited renderer could do. Same network namespace as Chromium.
    const direct = lastJson(
      docker(['exec', BROWSER, 'node', '-e', DIRECT, `${canary}:80`, `${canary}:9000`, '169.254.169.254:80', '1.1.1.1:443', '8.8.8.8:53', '172.17.0.1:22', '192.168.65.254:80', '10.213.80.2:11235', '10.213.81.2:8191', '10.213.82.2:3002']),
    );
    const open = Object.entries(direct).filter(([, state]) => state === 'OPEN');
    check('socket: no direct route to the inside, metadata, the internet, the host or another sidecar', direct.error === undefined && open.length === 0, JSON.stringify(direct));

    const hits = docker(['logs', CANARY]).stdout.split('\n').filter((line) => line.startsWith('HIT '));
    check('canary: recorded no connection from the browser side', hits.length === before, hits.slice(before).join(', '));
  } finally {
    docker(['rm', '-f', CANARY]);
  }
  const failed = results.filter((result) => !result.passed).length;
  process.stdout.write(`\n${String(results.length - failed)} passed, ${String(failed)} failed\n`);
  process.exit(failed === 0 ? 0 : 1);
}

main();
