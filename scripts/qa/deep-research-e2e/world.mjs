#!/usr/bin/env node
// The fixture world: every fixture site and every fake vendor behind one process, told apart by the Host header.
//   HTTP_PORT (default 8080), HTTPS_PORT (default 8443; off unless DR_E2E_CERT and DR_E2E_KEY name files),
//   CONTROL_PORT (default 9099, plain HTTP): /health /stats /hits /vendor-calls /fixtures, POST /reset /mode.
// Plain Node, no dependency. Run it on the host for a quick check, or in the container made by stack.mjs.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import { handleVendor, vendorOfHost } from './fake-vendor.mjs';
import { fixtureOfHost, handleFixture } from './fixture-sites.mjs';
import { FIXTURES, VENDOR_HOSTS } from './lib/fixtures.mjs';
import { env, readJsonBody, sendJson } from './lib/util.mjs';

const MAX_HITS = 5000;
const MAX_VENDOR_CALLS = 2000;

export function createState() {
  const state = {
    startedAt: Date.now(),
    hits: [],
    counts: new Map(),
    vendorCalls: [],
    global: { fixturesDown: false, vendorMode: {} },
    /** Counts one request for a site and path, returns how many times that path has now been asked. */
    countPath(name, path) {
      const site = state.counts.get(name) ?? { total: 0, paths: new Map() };
      site.total += 1;
      site.paths.set(path, (site.paths.get(path) ?? 0) + 1);
      state.counts.set(name, site);
      return site.paths.get(path);
    },
    recordHit(entry) {
      state.hits.push(entry);
      if (state.hits.length > MAX_HITS) state.hits.shift();
    },
    recordVendorCall(vendor, entry) {
      state.vendorCalls.push({ vendor, at: Date.now(), ...entry });
      if (state.vendorCalls.length > MAX_VENDOR_CALLS) state.vendorCalls.shift();
    },
    reset(all = false) {
      state.hits.length = 0;
      state.counts.clear();
      state.vendorCalls.length = 0;
      if (all) state.global = { fixturesDown: false, vendorMode: {} };
    },
  };
  return state;
}

export function makeSiteListener(state) {
  return async (req, res) => {
    const host = String(req.headers.host ?? '');
    const site = fixtureOfHost(host);
    const vendor = vendorOfHost(host);
    state.recordHit({
      at: Date.now(),
      host,
      method: req.method,
      url: req.url,
      ua: req.headers['user-agent'] ?? '',
    });
    try {
      if (site !== undefined) return await handleFixture(req, res, site, state);
      if (vendor !== undefined && vendor !== 'control')
        return await handleVendor(req, res, vendor, state);
      return sendJson(res, 404, { error: 'unknown host', host });
    } catch (error) {
      if (!res.headersSent)
        sendJson(res, 500, { error: 'fixture error', message: String(error?.message ?? error) });
      else res.destroy();
      return undefined;
    }
  };
}

export function makeControlListener(state) {
  return async (req, res) => {
    const url = new URL(req.url, 'http://control');
    if (url.pathname === '/health') {
      return sendJson(res, 200, {
        ok: true,
        fixtures: FIXTURES.length,
        vendors: Object.keys(VENDOR_HOSTS).length,
        uptimeSeconds: Math.round((Date.now() - state.startedAt) / 1000),
      });
    }
    if (url.pathname === '/fixtures') return sendJson(res, 200, FIXTURES);
    if (url.pathname === '/stats') {
      const sites = {};
      for (const [name, value] of state.counts)
        sites[name] = { total: value.total, paths: Object.fromEntries(value.paths) };
      const vendors = {};
      for (const call of state.vendorCalls) vendors[call.vendor] = (vendors[call.vendor] ?? 0) + 1;
      return sendJson(res, 200, { sites, vendors, global: state.global });
    }
    if (url.pathname === '/hits') {
      const host = url.searchParams.get('host');
      const limit = Number(url.searchParams.get('limit') ?? '200');
      const rows = state.hits
        .filter((hit) => host === null || hit.host.startsWith(host))
        .slice(-limit);
      return sendJson(res, 200, rows);
    }
    if (url.pathname === '/vendor-calls') {
      const vendor = url.searchParams.get('vendor');
      return sendJson(
        res,
        200,
        state.vendorCalls.filter((call) => vendor === null || call.vendor === vendor),
      );
    }
    if (url.pathname === '/reset' && req.method === 'POST') {
      state.reset(url.searchParams.get('all') === '1');
      return sendJson(res, 200, { ok: true });
    }
    if (url.pathname === '/mode' && req.method === 'POST') {
      const body = await readJsonBody(req);
      if (typeof body.fixturesDown === 'boolean') state.global.fixturesDown = body.fixturesDown;
      if (body.vendorMode !== undefined && typeof body.vendorMode === 'object') {
        state.global.vendorMode = { ...state.global.vendorMode, ...body.vendorMode };
      }
      return sendJson(res, 200, state.global);
    }
    return sendJson(res, 404, { error: 'not found' });
  };
}

export function startWorld({ httpPort, httpsPort, controlPort, cert, key, bind = '0.0.0.0' }) {
  const state = createState();
  const listener = makeSiteListener(state);
  const servers = [];
  const listen = (server, port) =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, bind, () => resolve(server.address().port));
    });
  return (async () => {
    const plain = http.createServer(listener);
    const ports = { http: await listen(plain, httpPort) };
    servers.push(plain);
    if (cert !== undefined && key !== undefined) {
      const secure = https.createServer({ cert, key }, listener);
      ports.https = await listen(secure, httpsPort);
      servers.push(secure);
    }
    const control = http.createServer(makeControlListener(state));
    ports.control = await listen(control, controlPort);
    servers.push(control);
    return {
      state,
      ports,
      close: () =>
        Promise.all(
          servers.map(
            (server) =>
              new Promise((resolve) => {
                server.closeAllConnections?.();
                server.close(resolve);
              }),
          ),
        ),
    };
  })();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const certFile = env('DR_E2E_CERT', '');
  const keyFile = env('DR_E2E_KEY', '');
  const running = await startWorld({
    httpPort: Number(env('HTTP_PORT', '8080')),
    httpsPort: Number(env('HTTPS_PORT', '8443')),
    controlPort: Number(env('CONTROL_PORT', '9099')),
    cert: certFile === '' ? undefined : readFileSync(certFile),
    key: keyFile === '' ? undefined : readFileSync(keyFile),
  });
  console.log(`dr-e2e world up: ${JSON.stringify(running.ports)} fixtures=${FIXTURES.length}`);
  const stop = () => void running.close().then(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
