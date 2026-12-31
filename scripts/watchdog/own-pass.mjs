#!/usr/bin/env node
// Signs the "it is us" pass the security watchdog verifies (src/own-pass). The private key stays on
// this machine; only the public key that keygen prints is ever given to the watchdog.
// `send` signs and submits in one step, `submit` hands over a signed pass. Both read OWN_PASS_BASE_URL
// and OWN_PASS_ADMIN_TOKEN (see admin-api.mjs) and print neither.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { adminApi } from './admin-api.mjs';

const ACTORS = ['owner', 'claude', 'clawai-agent', 'codex', 'deploy'];
const SCOPES = ['database', 'container', 'auth', 'web', 'server'];
const MAX_MINUTES = 120; // invariant(security): a pass never outlives the work it covers
const USAGE =
  'usage: own-pass.mjs keygen <actor> | sign|send <actor> <scope,scope> <minutes> | submit [token|-]';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

async function deliver(api, token) {
  const answer = await api.call('POST', 'own-pass', { token });
  if (answer.status === 200) {
    process.stdout.write('accepted\n');
  } else {
    process.stderr.write(`${answer.refusal}\n`);
    process.exitCode = 1;
  }
}

function tokenFrom(argument) {
  const fromStdin = argument === undefined || argument === '-';
  const token = (fromStdin ? readFileSync(0, 'utf8') : argument).trim();
  if (token === '') fail('no pass given');
  return token;
}

function signPass(actor, keyFile, scopeList, minutesText) {
  const scopes = [...new Set(scopeList.split(','))];
  const minutes = Number(minutesText);
  if (!scopes.every((scope) => SCOPES.includes(scope))) fail(`scopes: ${SCOPES.join(', ')}`);
  if (!(minutes > 0 && minutes <= MAX_MINUTES)) fail(`minutes: 1 to ${MAX_MINUTES}`);
  let key;
  try {
    key = readFileSync(keyFile);
  } catch {
    fail(`no key: run keygen ${actor} first`);
  }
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
  return `${body}.${sign(null, Buffer.from(body), key).toString('base64url')}`;
}

const [command, actor, scopeList = '', minutesText = ''] = process.argv.slice(2);
if (command !== 'submit' && !ACTORS.includes(actor)) fail(USAGE);
const directory = join(homedir(), '.clawai');
const keyFile = join(directory, `own-pass-${actor}.key`);

if (command === 'submit') {
  const api = adminApi(fail);
  await deliver(api, tokenFrom(actor));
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
  process.stdout.write(`${signPass(actor, keyFile, scopeList, minutesText)}\n`);
} else if (command === 'send') {
  const api = adminApi(fail);
  await deliver(api, signPass(actor, keyFile, scopeList, minutesText));
} else {
  fail(USAGE);
}
