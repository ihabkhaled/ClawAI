#!/usr/bin/env node
// Blocks or unblocks one address through the security watchdog (ADR-336). It never touches the
// firewall itself: the watchdog refuses private, own, admin and search-crawler addresses, keeps its
// caps, and every block ends after 24 hours. `block` only prints what it would do unless --yes is given.
import { isIP } from 'node:net';
import { adminApi } from './admin-api.mjs';

const USAGE = 'usage: block-ip.mjs list | block <ip> "<reason>" [--yes] | unblock <block id>';

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function show(answer) {
  if (answer.refusal !== null) fail(answer.refusal);
  return answer.body;
}

const args = process.argv.slice(2).filter((arg) => arg !== '--yes');
const confirmed = process.argv.includes('--yes');
const [command, target = '', reason = ''] = args;

if (command === 'list') {
  const body = show(await adminApi(fail).call('GET', 'response/blocks'));
  const rows = body.active.map((b) => `${b.id}  ${b.address}  until ${b.expiresAt}  ${b.kind}`);
  process.stdout.write(`${rows.join('\n') || 'no active blocks'}\n`);
} else if (command === 'block') {
  if (isIP(target) === 0) fail('give one IP address, not a range or a name');
  if (reason.trim().length < 3) fail('give a reason of 3 characters or more');
  if (!confirmed) {
    process.stdout.write(`would block ${target} for 24 hours; add --yes to do it\n`);
  } else {
    const request = { address: target, reason };
    const body = show(await adminApi(fail).call('POST', 'response/blocks', request));
    process.stdout.write(`blocked ${body.address} until ${body.expiresAt}, id ${body.id}\n`);
  }
} else if (command === 'unblock') {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(target)) fail(USAGE);
  const body = show(await adminApi(fail).call('POST', `response/blocks/${target}/unblock`));
  process.stdout.write(`unblocked ${body.address}\n`);
} else {
  fail(USAGE);
}
