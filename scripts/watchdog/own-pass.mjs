#!/usr/bin/env node
// Signs the "it is us" pass the security watchdog verifies (src/own-pass). The private key stays on
// this machine; only the public key that keygen prints is ever given to the watchdog.
// `submit` hands a signed pass to the watchdog. It reads OWN_PASS_BASE_URL (https, or http on
// localhost) and OWN_PASS_ADMIN_TOKEN (an admin access token) and prints neither.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ACTORS = ['owner', 'claude', 'clawai-agent', 'codex', 'deploy'];
const SCOPES = ['database', 'container', 'auth', 'web', 'server'];
const MAX_MINUTES = 120; // invariant(security): a pass never outlives the work it covers
const SUBMIT_PATH = '/api/v1/admin/watchdog/own-pass';
const SUBMIT_TIMEOUT_MS = 10_000; // invariant(protocol): one small request from a developer's shell
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
const USAGE =
  'usage: own-pass.mjs keygen <actor> | sign <actor> <scope,scope> <minutes> | submit [token|-]';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function submitUrl() {
  const base = process.env.OWN_PASS_BASE_URL ?? '';
  if (!URL.canParse(base)) fail('OWN_PASS_BASE_URL is missing or is not a URL');
  const url = new URL(base);
  const local = url.protocol === 'http:' && LOCAL_HOSTS.includes(url.hostname);
  if (url.protocol !== 'https:' && !local) {
    fail('OWN_PASS_BASE_URL must use https (http only for localhost)');
  }
  return new URL(`${url.pathname.replace(/\/+$/, '')}${SUBMIT_PATH}`, url.origin);
}

// Only fixed-shape fields of a refusal are shown, so an answer can never make us print a secret.
function refusalText(status, answer) {
  const code = /^[A-Z_]{1,40}$/.exec(answer?.errorCode ?? '')?.[0];
  const reason = /^Own-pass rejected: ([A-Za-z_-]{1,40})$/.exec(answer?.message ?? '')?.[1];
  return ['refused', status, code, reason].filter(Boolean).join(' ');
}

async function submit(argument) {
  const url = submitUrl();
  const bearer = (process.env.OWN_PASS_ADMIN_TOKEN ?? '').trim();
  if (!/^[\w.-]+$/.test(bearer)) fail('OWN_PASS_ADMIN_TOKEN is missing or malformed');
  const fromStdin = argument === undefined || argument === '-';
  const token = (fromStdin ? readFileSync(0, 'utf8') : argument).trim();
  if (token === '') fail('no pass given');

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
      redirect: 'error', // never carry the admin token anywhere else
      signal: AbortSignal.timeout(SUBMIT_TIMEOUT_MS),
    });
  } catch {
    // The underlying error names the host, so it is not repeated.
    process.stderr.write('not submitted: the watchdog could not be reached\n');
    process.exitCode = 1;
    return;
  }
  const answer = await response.json().catch(() => null);
  if (response.status === 200) {
    process.stdout.write('accepted\n');
  } else {
    process.stderr.write(`${refusalText(response.status, answer)}\n`);
    process.exitCode = 1;
  }
}

const [command, actor, scopeList = '', minutesText = ''] = process.argv.slice(2);
if (command !== 'submit' && !ACTORS.includes(actor)) fail(USAGE);
const directory = join(homedir(), '.clawai');
const keyFile = join(directory, `own-pass-${actor}.key`);

if (command === 'submit') {
  await submit(actor);
} else if (command === 'keygen') {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try {
    const pem = privateKey.export({ format: 'pem', type: 'pkcs8' });
    writeFileSync(keyFile, pem, { mode: 0o600, flag: 'wx' });
  } catch (error) {
    fail(`not written: ${error.code === 'EEXIST' ? `${keyFile} already exists` : error.message}`);
  }
  process.stdout.write(publicKey.export({ format: 'pem', type: 'spki' }));
} else if (command === 'sign') {
  const scopes = [...new Set(scopeList.split(','))];
  const minutes = Number(minutesText);
  if (!scopes.every((scope) => SCOPES.includes(scope))) fail(`scopes: ${SCOPES.join(', ')}`);
  if (!(minutes > 0 && minutes <= MAX_MINUTES)) fail(`minutes: 1 to ${MAX_MINUTES}`);
  const issuedAt = Date.now();
  const payload = {
    v: 1,
    actor,
    scopes,
    issuedAt,
    expiresAt: issuedAt + Math.round(minutes * 60_000),
    nonce: randomBytes(18).toString('base64url'),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = sign(null, Buffer.from(body), readFileSync(keyFile)).toString('base64url');
  process.stdout.write(`${body}.${signature}\n`);
} else {
  fail(USAGE);
}
