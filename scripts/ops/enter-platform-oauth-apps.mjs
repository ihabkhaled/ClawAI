#!/usr/bin/env node
// Enters the OAuth apps of the platform connections (Google, Microsoft, Slack, ...) through the admin API.
//
//   node scripts/ops/enter-platform-oauth-apps.mjs --file <path> --base <https://host> [--only google,slack] [--ca <pem>] [--apply]
//
// * The file holds the client ids and secrets (JSON, or a dotenv file, see below). It is read here and never copied.
// * The administrator signs in with CLAW_ADMIN_EMAIL and CLAW_ADMIN_PASSWORD from the environment.
// * Dry run by default: it reads what is saved and says what it WOULD do. Only --apply writes.
// * It prints app names and a status word only. No client id, secret, password, token or response body is ever printed.
//
// JSON file:   { "apps": { "google": { "clientId": "...", "clientSecret": "..." }, "slack": { ... } } }
//   Optional per app: slugs, tokenAuthMethod, scopeSeparator, extraAuthorizeParams, usePkce, authorizeUrl, tokenUrl,
//   revocationUrl. A known app (google, github, microsoft, slack, hubspot, figma, dropbox, asana) already carries its platform
//   slugs and parameters; any other name must list its slugs.
// Dotenv file: <APP>_CLIENT_ID=... and <APP>_CLIENT_SECRET=... for the known apps (GOOGLE_CLIENT_ID, ...). Other lines
//   are counted and ignored.
//
// Runbook: docs/11-runbooks/runbook-platform-connections-go-live.md
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { pathToFileURL } from 'node:url';

const API = '/api/v1';
const REQUEST_TIMEOUT_MS = 30_000; // invariant(operator-tool): one admin call to the gateway; a longer wait means the stack is down.
const GOOGLE_SLUGS = [
  'google-drive',
  'gmail',
  'google-docs',
  'google-sheets',
  'google-slides',
  'google-calendar',
  'google-chat',
  'google-contacts',
  'google-tasks',
];

/** What each known vendor needs, so the file only carries the client id and secret. Secret: 'required' | 'optional' | 'none'. */
export const KNOWN_APPS = {
  google: {
    slugs: GOOGLE_SLUGS,
    secret: 'required',
    tokenAuthMethod: 'CLIENT_SECRET_POST',
    extraAuthorizeParams: { access_type: 'offline', prompt: 'consent' },
  },
  github: {
    slugs: ['github'],
    secret: 'required',
    tokenAuthMethod: 'CLIENT_SECRET_POST',
    extraAuthorizeParams: {},
  },
  microsoft: {
    slugs: ['microsoft-365', 'fabric-iq'],
    secret: 'none',
    tokenAuthMethod: 'NONE',
    extraAuthorizeParams: {},
  },
  slack: {
    slugs: ['slack'],
    secret: 'required',
    tokenAuthMethod: 'CLIENT_SECRET_POST',
    extraAuthorizeParams: {},
    // Slack's sign-in host differs from its MCP host, so discovery refuses it: the app must name both addresses.
    authorizeUrl: 'https://slack.com/oauth/v2_user/authorize',
    tokenUrl: 'https://slack.com/api/oauth.v2.user.access',
  },
  hubspot: {
    slugs: ['hubspot'],
    secret: 'optional',
    tokenAuthMethod: 'CLIENT_SECRET_POST',
    extraAuthorizeParams: {},
  },
  figma: { slugs: ['figma'], secret: 'none', tokenAuthMethod: 'NONE', extraAuthorizeParams: {} },
  dropbox: {
    slugs: ['dropbox'],
    secret: 'optional',
    tokenAuthMethod: 'CLIENT_SECRET_POST',
    extraAuthorizeParams: {},
  },
  asana: {
    slugs: ['asana'],
    secret: 'required',
    tokenAuthMethod: 'CLIENT_SECRET_POST',
    extraAuthorizeParams: {},
  },
};

const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/u;
const ADDRESS_KEYS = ['authorizeUrl', 'tokenUrl', 'revocationUrl'];
const METHODS = new Set(['CLIENT_SECRET_POST', 'CLIENT_SECRET_BASIC', 'NONE']);

class Refused extends Error {}

export function parseArgs(argv) {
  const out = { apply: false, file: null, base: null, only: null, ca: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => {
      i += 1;
      if (i >= argv.length) throw new Refused(`${arg} needs a value`);
      return argv[i];
    };
    if (arg === '--apply') out.apply = true;
    else if (arg === '--file') out.file = value();
    else if (arg === '--base') out.base = value();
    else if (arg === '--only')
      out.only = value()
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    else if (arg === '--ca') out.ca = value();
    else throw new Refused(`unknown option ${arg}`);
  }
  return out;
}

function parseDotenv(text) {
  const values = new Map();
  let ignored = 0;
  for (const line of text.split(/\r?\n/u)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/u.exec(line);
    if (match === null) {
      if (line.trim() !== '' && !line.trim().startsWith('#')) ignored += 1;
      continue;
    }
    values.set(match[1], match[2].replace(/^(["'])(.*)\1$/u, '$2'));
  }
  const apps = {};
  for (const name of Object.keys(KNOWN_APPS)) {
    const prefix = name.toUpperCase();
    const clientId = values.get(`${prefix}_CLIENT_ID`);
    if (clientId === undefined || clientId === '') continue;
    apps[name] = { clientId };
    const secret = values.get(`${prefix}_CLIENT_SECRET`);
    if (secret !== undefined && secret !== '') apps[name].clientSecret = secret;
  }
  return { apps, ignored };
}

/** Reads the file. Returns { apps, ignored }. Throws Refused with a message that never quotes file content. */
export function readAppsFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Refused('the apps file cannot be read');
  }
  if (path.toLowerCase().endsWith('.json')) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Refused('the apps file is not valid JSON');
    }
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      parsed.apps === null ||
      typeof parsed.apps !== 'object'
    ) {
      throw new Refused('the apps file needs an "apps" object');
    }
    return { apps: parsed.apps, ignored: 0 };
  }
  return parseDotenv(text);
}

/** The PUT replaces the whole app, so an address the file does not name keeps the one already saved. */
function keepSavedAddresses(body, saved) {
  for (const key of ADDRESS_KEYS) body[key] ??= saved?.[key] ?? null;
}

/** The body of one PUT, or throws Refused naming the app and the problem (never a value). */
export function buildBody(name, entry) {
  if (!NAME_PATTERN.test(name)) throw new Refused(`${name}: not a valid app name`);
  if (entry === null || typeof entry !== 'object')
    throw new Refused(`${name}: the entry is not an object`);
  const known = KNOWN_APPS[name];
  const slugs = entry.slugs ?? known?.slugs;
  if (!Array.isArray(slugs) || slugs.length === 0)
    throw new Refused(`${name}: not a known app, so "slugs" is required`);
  if (typeof entry.clientId !== 'string' || entry.clientId === '')
    throw new Refused(`${name}: clientId is missing`);
  const method = entry.tokenAuthMethod ?? known?.tokenAuthMethod ?? 'CLIENT_SECRET_POST';
  if (!METHODS.has(method))
    throw new Refused(`${name}: tokenAuthMethod is not one of ${[...METHODS].join(', ')}`);
  const body = {
    clientId: entry.clientId,
    tokenAuthMethod: method,
    scopeSeparator: entry.scopeSeparator ?? ' ',
    extraAuthorizeParams: entry.extraAuthorizeParams ?? known?.extraAuthorizeParams ?? {},
    usePkce: entry.usePkce ?? true,
    authorizeUrl: entry.authorizeUrl ?? known?.authorizeUrl ?? null,
    tokenUrl: entry.tokenUrl ?? known?.tokenUrl ?? null,
    revocationUrl: entry.revocationUrl ?? null,
    slugs: [...new Set(slugs)],
  };
  if (typeof entry.clientSecret === 'string' && entry.clientSecret !== '')
    body.clientSecret = entry.clientSecret;
  return body;
}

function baseUrl(raw) {
  if (raw === null || raw === '')
    throw new Refused('--base (or CLAW_BASE_URL) is required, for example https://claw-ai.co');
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Refused('--base is not a valid address');
  }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new Refused('--base must be https (plain http only for a loopback test server)');
  }
  return url;
}

function request(base, ca, method, path, { token, body } = {}) {
  const url = new URL(`${API}${path}`, base);
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(
      url,
      {
        method,
        timeout: REQUEST_TIMEOUT_MS,
        ca: ca ?? undefined,
        headers: {
          accept: 'application/json',
          ...(payload === undefined
            ? {}
            : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) }),
          ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode ?? 0, json });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => reject(new Refused(`cannot reach ${url.host}`)));
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

function sameSet(a, b) {
  return a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
}

/** What would change, in words that carry no value. */
function describePlan(name, body, saved, secretRule) {
  if (saved === undefined) return { action: 'create', note: secretRule };
  const changes = [];
  if (saved.clientId !== body.clientId) changes.push('client id');
  if (!sameSet(saved.slugs ?? [], body.slugs)) changes.push('platform list');
  if (saved.tokenAuthMethod !== body.tokenAuthMethod) changes.push('token method');
  if (
    JSON.stringify(saved.extraAuthorizeParams ?? {}) !== JSON.stringify(body.extraAuthorizeParams)
  )
    changes.push('extra parameters');
  if (ADDRESS_KEYS.some((key) => (saved[key] ?? null) !== body[key]))
    changes.push('sign-in addresses');
  if (body.clientSecret !== undefined)
    changes.push('secret (replaced; the stored one cannot be compared)');
  return changes.length === 0
    ? { action: 'unchanged', note: '' }
    : { action: 'update', note: changes.join(', ') };
}

/**
 * The whole tool. io = { out(line), err(line) }. Returns the exit code: 0 all good, 1 something failed, 2 refused to start.
 */
export async function run(argv, env, io) {
  try {
    const args = parseArgs(argv);
    if (args.file === null) throw new Refused('--file <path> is required');
    const base = baseUrl(args.base ?? env.CLAW_BASE_URL ?? null);
    const email = env.CLAW_ADMIN_EMAIL;
    const password = env.CLAW_ADMIN_PASSWORD;
    if (!email || !password)
      throw new Refused('CLAW_ADMIN_EMAIL and CLAW_ADMIN_PASSWORD must be set in the environment');
    const { apps, ignored } = readAppsFile(args.file);
    let names = Object.keys(apps);
    if (args.only !== null) {
      const missing = args.only.filter((name) => !names.includes(name));
      if (missing.length > 0)
        throw new Refused(`--only names an app that is not in the file: ${missing.join(', ')}`);
      names = names.filter((name) => args.only.includes(name));
    }
    if (names.length === 0) throw new Refused('the file holds no app to enter');
    const bodies = new Map();
    for (const name of names) bodies.set(name, buildBody(name, apps[name]));
    let ca = null;
    if (args.ca !== null) {
      try {
        ca = readFileSync(args.ca);
      } catch {
        throw new Refused('the --ca file cannot be read');
      }
    }

    io.out(
      `${args.apply ? 'APPLY' : 'DRY RUN (nothing is written; add --apply)'} against ${base.host}, ${names.length} app(s)`,
    );
    if (ignored > 0)
      io.out(`note: ${ignored} line(s) of the file were not understood and were ignored`);

    const login = await request(base, ca, 'POST', '/auth/login', {
      body: { email, password, clientKind: 'CLI' },
    });
    const token = login.json?.tokens?.accessToken;
    if (login.status !== 200 || typeof token !== 'string') {
      io.err(
        `sign-in failed (HTTP ${login.status}); check the account, or whether it needs a bot check or a password change`,
      );
      return 1;
    }
    const list = await request(base, ca, 'GET', '/plugins/admin/oauth-apps', { token });
    if (list.status !== 200 || !Array.isArray(list.json)) {
      io.err(
        `cannot read the saved apps (HTTP ${list.status}); the account needs the plugins admin permission`,
      );
      return 1;
    }
    const saved = new Map(list.json.map((app) => [app.name, app]));

    let failed = 0;
    for (const name of names) {
      const body = bodies.get(name);
      const secretRule = KNOWN_APPS[name]?.secret ?? 'unknown';
      keepSavedAddresses(body, saved.get(name));
      const plan = describePlan(name, body, saved.get(name), '');
      const warnings = [];
      if (
        secretRule === 'required' &&
        body.clientSecret === undefined &&
        !saved.get(name)?.hasSecret
      ) {
        warnings.push('this vendor needs a secret and none is in the file or saved');
      }
      const tail = [plan.note, ...warnings].filter(Boolean).join('; ');
      if (!args.apply) {
        io.out(`${name}: would ${plan.action}${tail ? ` (${tail})` : ''}`);
        if (warnings.length > 0) failed += 1;
        continue;
      }
      if (warnings.length > 0) {
        io.out(`${name}: SKIPPED (${warnings.join('; ')})`);
        failed += 1;
        continue;
      }
      if (plan.action === 'unchanged') {
        io.out(`${name}: unchanged`);
        continue;
      }
      const put = await request(base, ca, 'PUT', `/plugins/admin/oauth-apps/${name}`, {
        token,
        body,
      });
      if (put.status === 200)
        io.out(
          `${name}: ${plan.action === 'create' ? 'created' : 'updated'}${plan.note ? ` (${plan.note})` : ''}`,
        );
      else {
        io.out(`${name}: FAILED (HTTP ${put.status})`);
        failed += 1;
      }
    }
    io.out(failed === 0 ? 'done' : `done with ${failed} problem(s)`);
    return failed === 0 ? 0 : 1;
  } catch (error) {
    io.err(
      error instanceof Refused
        ? `refused: ${error.message}`
        : 'failed: an unexpected error (no detail is printed on purpose)',
    );
    return error instanceof Refused ? 2 : 1;
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const code = await run(process.argv.slice(2), process.env, {
    out: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
  });
  process.exitCode = code;
}
