// Calls the real HTTP entry points of the local stack (the nginx gateway) with the local certificate authority.
// Reads ADMIN_EMAIL and ADMIN_PASSWORD from the local .env and never prints them.
import { existsSync, readFileSync } from 'node:fs';
import https from 'node:https';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './util.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BASE = env('DR_E2E_API', 'https://claw.local/api/v1');
export const SITE = env('DR_E2E_SITE', 'https://claw.local');

function findFile(names, starts) {
  for (const start of starts) {
    let dir = start;
    for (let i = 0; i < 8; i += 1) {
      for (const name of names) if (existsSync(resolve(dir, name))) return resolve(dir, name);
      dir = dirname(dir);
    }
  }
  return null;
}

const caFile = env('DR_E2E_CA', findFile(['certs/rootCA.pem'], [HERE, 'D:/Freelance/Claw']));
const agent = new https.Agent({
  ca: caFile === null ? undefined : readFileSync(caFile),
  keepAlive: true,
  maxSockets: 8,
});

export function readDotEnv(keys) {
  const file = env('DR_E2E_ENV_FILE', findFile(['.env'], [HERE, 'D:/Freelance/Claw']));
  const out = {};
  if (file === null) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/u)) {
    const match = /^([A-Z0-9_]+)=(.*)$/u.exec(line);
    if (match !== null && keys.includes(match[1]))
      out[match[1]] = match[2].replace(/^["']|["']$/gu, '');
  }
  return out;
}

/** One call. Returns {status, json, text, headers}; never throws on an HTTP error status. */
export function call(
  method,
  path,
  { token, body, headers = {}, timeout = 30_000, base = BASE } = {},
) {
  const url = new URL(path.startsWith('http') ? path : `${base}${path}`);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolveCall, reject) => {
    const req = https.request(
      url,
      {
        method,
        agent,
        timeout,
        headers: {
          accept: 'application/json',
          ...(payload === undefined
            ? {}
            : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try {
            json = JSON.parse(text);
          } catch {
            /* not json */
          }
          resolveCall({ status: res.statusCode ?? 0, json, text, headers: res.headers });
        });
      },
    );
    req.on('timeout', () =>
      req.destroy(new Error(`timeout after ${timeout}ms: ${method} ${url.pathname}`)),
    );
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

export async function login(email, password) {
  // The login route is rate limited per address (HTTP 429): wait as long as it says and try again, a few times.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const res = await call('POST', '/auth/login', { body: { email, password } });
    const token = res.json?.tokens?.accessToken ?? res.json?.data?.tokens?.accessToken;
    if (res.status === 200 && typeof token === 'string')
      return { token, user: res.json.user ?? res.json.data?.user ?? null, raw: res.json };
    if (res.status !== 429) throw new Error(`login failed for ${email}: HTTP ${res.status}`);
    const wait = Number(res.headers['retry-after'] ?? 20);
    await new Promise((done) => setTimeout(done, Math.min(Math.max(wait, 5), 70) * 1000));
  }
  throw new Error(`login rate limited for ${email} after 8 tries`);
}

export async function adminToken() {
  const { ADMIN_EMAIL, ADMIN_PASSWORD } = readDotEnv(['ADMIN_EMAIL', 'ADMIN_PASSWORD']);
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD)
    throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD are not set in the local .env');
  return (await login(ADMIN_EMAIL, ADMIN_PASSWORD)).token;
}
