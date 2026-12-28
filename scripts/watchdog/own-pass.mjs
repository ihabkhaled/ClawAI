#!/usr/bin/env node
// Signs the "it is us" pass the security watchdog verifies (src/own-pass). The private key stays on
// this machine; only the public key that keygen prints is ever given to the watchdog.
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const ACTORS = ['owner', 'claude', 'clawai-agent', 'codex', 'deploy'];
const SCOPES = ['database', 'container', 'auth', 'web', 'server'];
const MAX_MINUTES = 120; // invariant(security): a pass never outlives the work it covers
const USAGE = 'usage: own-pass.mjs keygen <actor> | sign <actor> <scope,scope> <minutes>';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

const [command, actor, scopeList = '', minutesText = ''] = process.argv.slice(2);
if (!ACTORS.includes(actor)) fail(USAGE);
const directory = join(homedir(), '.clawai');
const keyFile = join(directory, `own-pass-${actor}.key`);

if (command === 'keygen') {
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
