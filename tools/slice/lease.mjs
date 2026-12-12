#!/usr/bin/env node
// slice:lease — one slice at a time owns the shared dev stack (https://claw.local)
// live lane. A file-based lease with a TTL, a FIFO of waiters and dead-owner
// reclaim. Advisory only: this tool NEVER starts or stops a container.
//
//   slice:lease acquire <slice> [--ttl 45m] [--services chat-service,frontend] [--owner-pid <pid>] [--no-wait] [--json]
//   slice:lease renew <slice> [--ttl 45m]
//   slice:lease release <slice> [--force]
//   slice:lease status [--json]
//
// Exit: 0 ok; 1 bad input; 3 refused (held by another slice, or by you already);
// 4 waited 60 minutes without getting the lease.
import { createLease, LeaseError, parseServices, DEFAULT_TTL_MS } from './lib/lease-core.mjs';
import {
  EXIT_WAIT_CAP,
  LEASE_POLL_MS,
  LEASE_WAIT_CAP_MS,
  envMs,
  formatDuration,
  parseDuration,
  safeUnlink,
  takeFlag,
  takeOption,
} from './lib/queue-fs.mjs';
import { isMain } from '../lib/repo.mjs';

const USAGE = `usage:
  slice:lease acquire <slice> [--ttl 45m] [--services a,b] [--owner-pid <pid>] [--no-wait] [--json]
  slice:lease renew <slice> [--ttl 45m]
  slice:lease release <slice> [--force]
  slice:lease status [--json]
exit: 0 ok; 1 bad input; 3 refused; 4 waited 60 min without the lease
This tool only records who uses the lane. It never starts or stops containers.`;

export function describeLease(lease, nowMs) {
  const left = formatDuration(Math.max(0, lease.expiresAt - nowMs));
  const services = lease.services?.length ? lease.services.join(', ') : 'none declared';
  return `slice "${lease.slice}" until ${new Date(lease.expiresAt).toISOString()} (${left} left); services pointed at its worktree: ${services}`;
}

const SERVICES_NOTE =
  'Services are recorded for humans only: this tool never starts or stops containers.';

export async function main(argv, io = {}) {
  const out = io.out ?? ((text) => process.stdout.write(text));
  const err = io.err ?? ((text) => process.stderr.write(text));
  const env = io.env ?? process.env;
  const now = io.now ?? Date.now;
  let args = argv;
  try {
    const [command, ...rest] = args;
    if (!command || command === '--help' || command === '-h') {
      out(`${USAGE}\n`);
      return command ? 0 : 1;
    }
    let json;
    [json, args] = takeFlag(rest, '--json');
    const lease = createLease({ env, now, ...io.lease });

    if (command === 'status') {
      const info = lease.status();
      if (json) {
        out(`${JSON.stringify(info, null, 2)}\n`);
        return 0;
      }
      out(`slice lease ${info.dir}\n`);
      if (info.status === 'none') out('free: nobody holds the dev-stack lease\n');
      else if (info.status === 'active') out(`held: ${describeLease(info.lease, now())}\n`);
      else out(`reclaimable (${info.reason}): ${info.lease.slice} - the next acquire takes it\n`);
      info.waiting.forEach((w, i) => out(`  waiting ${i + 1}: ${w.slice} (pid ${w.pid})\n`));
      return 0;
    }

    if (command === 'acquire') {
      let ttlText;
      let services;
      let ownerPid;
      let noWait;
      [ttlText, args] = takeOption(args, '--ttl');
      [services, args] = takeOption(args, '--services');
      [ownerPid, args] = takeOption(args, '--owner-pid');
      [noWait, args] = takeFlag(args, '--no-wait');
      const [slice] = args;
      const ttlMs = ttlText === undefined ? DEFAULT_TTL_MS : parseDuration(ttlText);
      if (ttlMs === null)
        throw new LeaseError(`unreadable --ttl "${ttlText}" (try 45m, 2h)`, 1, 'input');
      const owner = ownerPid ?? env.CLAW_LEASE_OWNER_PID;
      if (owner !== undefined && !/^\d+$/.test(String(owner))) {
        throw new LeaseError(`--owner-pid must be a process id, got "${owner}"`, 1, 'input');
      }
      let waiter = null;
      const dropWaiter = () => waiter && safeUnlink(waiter.path);
      const signals = ['SIGINT', 'SIGTERM'].map((signal) => {
        const handler = () => {
          dropWaiter();
          process.exit(signal === 'SIGINT' ? 130 : 143);
        };
        process.on(signal, handler);
        return [signal, handler];
      });
      let last = -Infinity;
      try {
        const held = await lease.acquire({
          slice,
          ttlMs,
          services: parseServices(services),
          ownerPid: owner === undefined ? null : Number(owner),
          wait: !noWait,
          pollMs: envMs(env, 'CLAW_LEASE_POLL_MS', LEASE_POLL_MS, {
            min: 20,
            max: LEASE_POLL_MS * 6,
          }),
          waitCapMs: envMs(env, 'CLAW_LEASE_WAIT_CAP_MS', LEASE_WAIT_CAP_MS, {
            max: LEASE_WAIT_CAP_MS,
          }),
          onWaiter: (w) => {
            waiter = w;
          },
          onWait: ({ waitedMs, ahead, holder }) => {
            if (waitedMs - last < 30_000 && last !== -Infinity) return;
            last = waitedMs;
            err(
              `slice:lease: waiting (${ahead} ahead, waited ${formatDuration(waitedMs)})${holder ? `; held by "${holder.slice}"` : ''}\n`,
            );
          },
        });
        if (json) out(`${JSON.stringify(held, null, 2)}\n`);
        else {
          out(`lease acquired: ${describeLease(held, now())}\n`);
          out(`${SERVICES_NOTE}\n`);
        }
        return 0;
      } finally {
        for (const [signal, handler] of signals) process.off(signal, handler);
      }
    }

    if (command === 'renew') {
      let ttlText;
      [ttlText, args] = takeOption(args, '--ttl');
      const ttlMs = ttlText === undefined ? undefined : parseDuration(ttlText);
      if (ttlText !== undefined && ttlMs === null) {
        throw new LeaseError(`unreadable --ttl "${ttlText}" (try 45m, 2h)`, 1, 'input');
      }
      const renewed = lease.renew(args[0], ttlMs);
      out(
        json
          ? `${JSON.stringify(renewed, null, 2)}\n`
          : `lease renewed: ${describeLease(renewed, now())}\n`,
      );
      return 0;
    }

    if (command === 'release') {
      let force;
      [force, args] = takeFlag(args, '--force');
      const result = lease.release(args[0], { force });
      if (json) out(`${JSON.stringify(result, null, 2)}\n`);
      else if (!result.released) out(`nothing to release: nobody holds the lease\n`);
      else out(`lease released (was ${result.holder}${result.forced ? ', forced' : ''})\n`);
      return 0;
    }

    err(`slice:lease: unknown command "${command}"\n${USAGE}\n`);
    return 1;
  } catch (error) {
    if (error instanceof LeaseError) {
      err(`slice:lease: ${error.message}\n`);
      return error.code === 4 ? EXIT_WAIT_CAP : error.code;
    }
    throw error;
  }
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`slice:lease: ${error?.stack ?? error}\n`);
      process.exit(1);
    },
  );
}
