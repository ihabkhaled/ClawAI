#!/usr/bin/env node
/**
 * Replays recorded attack shapes against a LOCAL stack and says whether each was refused (ADR-284).
 *
 *   node tools/security/attack-replay.mjs --target=https://localhost
 *   node tools/security/attack-replay.mjs --target=http://127.0.0.1:4000 --from=watchdog-events.json
 *
 * `--from` takes `infra/security-samples/attack-shapes.json` (the default) or an events file exported
 * from the watchdog as JSON. A target that is not this machine is refused before anything is sent,
 * and there is no flag that changes that. For the local HTTPS edge, trust its root certificate with
 * NODE_EXTRA_CA_CERTS=certs/rootCA.pem; certificate checking is never turned off.
 *
 * Exit: 0 every request refused · 1 at least one got through · 2 nothing could be concluded.
 */
import dns from 'node:dns/promises';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DEFAULT_SHAPES = path.join(REPO, 'infra/security-samples/attack-shapes.json');
const METHODS = new Set(['GET', 'HEAD', 'POST', 'OPTIONS']);
const MAX_SHAPES = 200;
const MAX_PATH = 4096;
const MAX_HEADER = 512;
const TIMEOUT_MS = 10_000;

const LOOPBACK = new net.BlockList();
LOOPBACK.addSubnet('127.0.0.0', 8, 'ipv4');
LOOPBACK.addAddress('::1', 'ipv6');

export class ReplayRefusal extends Error {}

const isLoopback = ({ address, family }) => LOOPBACK.check(address, family === 6 ? 'ipv6' : 'ipv4');

/**
 * The address to connect to, only when EVERY address the name resolves to is this machine. The
 * request then goes to that address, so a second DNS answer cannot move it somewhere else.
 */
export async function resolveLocalTarget(value, lookup = dns.lookup) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ReplayRefusal(`Not a URL: ${value}`);
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new ReplayRefusal('The target must be a plain http or https address.');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = net.isIP(hostname);
  const addresses = family
    ? [{ address: hostname, family }]
    : await lookup(hostname, { all: true });
  if (addresses.length === 0 || !addresses.every(isLoopback)) {
    throw new ReplayRefusal(
      `${hostname} is not this machine. Attacks are replayed against a local stack only.`,
    );
  }
  const chosen = addresses.find((entry) => entry.family === 4) ?? addresses[0];
  return {
    protocol: url.protocol,
    hostname,
    address: chosen.address,
    port: Number(url.port || (url.protocol === 'https:' ? 443 : 80)),
    hostHeader: url.host,
  };
}

const headerText = (value) =>
  typeof value === 'string' && value !== '' && value !== '-'
    ? value.replace(/[^\x20-\x7e]/g, '').slice(0, MAX_HEADER)
    : null;

/** One shape from a sample entry or an exported event; null when it cannot be sent safely. */
export function toShape(row) {
  const recorded = row?.evidence?.evidence ?? row?.evidence ?? row;
  const requestPath = recorded?.path;
  const method = String(recorded?.method ?? 'GET').toUpperCase();
  if (!METHODS.has(method) || typeof requestPath !== 'string') return null;
  // Origin form only: `http://somewhere/` as a request target could be forwarded by a proxy.
  if (!requestPath.startsWith('/') || requestPath.length > MAX_PATH) return null;
  if (!/^[\x21-\x7e]+$/.test(requestPath)) return null;
  return {
    name: String(row.name ?? row.kind ?? requestPath).slice(0, 120),
    method,
    path: requestPath,
    userAgent: headerText(recorded.userAgent),
    referer: headerText(recorded.referer),
  };
}

export function readShapes(document) {
  const rows = Array.isArray(document) ? document : (document?.shapes ?? document?.items ?? []);
  const shapes = rows.slice(0, MAX_SHAPES).map(toShape);
  return { shapes: shapes.filter(Boolean), skipped: rows.length - shapes.filter(Boolean).length };
}

/** A redirect to the same path (http to https) refused nothing: the real answer is elsewhere. */
function judgeStatus(status, location, requestPath) {
  if (status >= 200 && status < 300)
    return { verdict: 'got-through', detail: `answered ${status}` };
  if (status >= 500) return { verdict: 'got-through', detail: `server error ${status}` };
  if (status >= 300 && status < 400 && location?.endsWith(requestPath)) {
    return { verdict: 'inconclusive', detail: `${status} to the same path; use ${location}` };
  }
  return { verdict: 'refused', detail: `answered ${status}` };
}

/** Sends one shape. Redirects are never followed. */
export function sendShape(target, shape, timeoutMs = TIMEOUT_MS) {
  const transport = target.protocol === 'https:' ? https : http;
  const headers = {
    host: target.hostHeader,
    'user-agent': shape.userAgent ?? 'claw-attack-replay',
  };
  if (shape.referer) headers.referer = shape.referer;
  if (shape.method === 'POST') headers['content-length'] = '0';
  return new Promise((resolve) => {
    const request = transport.request(
      {
        host: target.address,
        port: target.port,
        method: shape.method,
        path: shape.path,
        headers,
        servername: net.isIP(target.hostname) ? '' : target.hostname,
        agent: false,
      },
      (response) => {
        resolve(judgeStatus(response.statusCode ?? 0, response.headers.location, shape.path));
        response.destroy();
      },
    );
    request.setTimeout(timeoutMs, () => request.destroy(new Error('no answer in time')));
    request.on('error', (error) => {
      // The edge closes the connection without an answer for known scanner paths (nginx 444).
      const closed = error.code === 'ECONNRESET';
      resolve({
        verdict: closed ? 'refused' : 'inconclusive',
        detail: closed ? 'connection closed' : (error.code ?? error.message),
      });
    });
    request.end();
  });
}

export function exitCodeFor(results) {
  if (results.some((result) => result.verdict === 'got-through')) return 1;
  const concluded = results.length > 0 && results.every((result) => result.verdict === 'refused');
  return concluded ? 0 : 2;
}

function option(argv, name) {
  return argv.find((entry) => entry.startsWith(`--${name}=`))?.slice(name.length + 3);
}

export async function main(argv, print = (line) => process.stdout.write(`${line}\n`)) {
  const wanted = option(argv, 'target');
  if (!wanted) {
    print('Usage: node tools/security/attack-replay.mjs --target=<local url> [--from=<file>]');
    return 2;
  }
  let target;
  let loaded;
  try {
    target = await resolveLocalTarget(wanted);
    loaded = readShapes(
      JSON.parse(fs.readFileSync(option(argv, 'from') ?? DEFAULT_SHAPES, 'utf8')),
    );
  } catch (error) {
    print(`Refused: ${error.message}`);
    return 2;
  }
  const results = [];
  for (const shape of loaded.shapes) {
    const result = await sendShape(target, shape);
    results.push(result);
    print(`${result.verdict.padEnd(12)} ${shape.method} ${shape.name} (${result.detail})`);
  }
  const count = (verdict) => results.filter((result) => result.verdict === verdict).length;
  print(
    `refused ${count('refused')}, got through ${count('got-through')}, inconclusive ${count('inconclusive')}, skipped ${loaded.skipped}`,
  );
  return exitCodeFor(results);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main(process.argv.slice(2));
}
