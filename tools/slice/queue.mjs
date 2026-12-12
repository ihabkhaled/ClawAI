#!/usr/bin/env node
// slice:queue — a machine-wide FIFO queue for heavy jobs (tests, typecheck,
// build, browser runs) so several slices working at once cannot saturate the
// machine. N slots (default 4, CLAW_SLICE_SLOTS=1..8); extra jobs wait their turn.
//
//   npm run slice:queue -- <command...>      run a command in a slot
//   npm run slice:queue -- --status [--json] who holds slots, who waits
//
// Exit code: the command's own; 4 = waited 45 minutes without getting a slot;
// 127 = the command could not be started. See rules/34 and docs for the model.
import { createQueue } from './lib/queue-core.mjs';
import { formatDuration, resolveSlots } from './lib/queue-fs.mjs';
import { runQueued } from './lib/queue-run.mjs';
import { isMain } from '../lib/repo.mjs';

const USAGE = `usage:
  slice:queue [--label <text>] -- <command> [args...]   run a heavy command in a slot
  slice:queue --status [--json]                         show holders and waiters
env: CLAW_SLICE_SLOTS (1..8, default 4)
exit: the command's code; 4 = no slot within 45 min; 127 = command not found`;

/** Split `[--label x] [--] cmd args...`. Everything after the first non-option (or `--`) is the command. */
export function parseQueueArgs(argv) {
  const options = { label: undefined, status: false, json: false, help: false, command: [] };
  let index = 0;
  for (; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--') {
      index += 1;
      break;
    }
    if (arg === '--status') options.status = true;
    else if (arg === '--json') options.json = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--label') {
      options.label = argv[index + 1];
      index += 1;
    } else if (arg.startsWith('--label=')) options.label = arg.slice('--label='.length);
    else break;
  }
  options.command = argv.slice(index);
  return options;
}

export function formatStatus(snap, nowMs = Date.now()) {
  const lines = [
    `slice queue ${snap.dir}`,
    `${snap.holders.length}/${snap.slots} slots busy, ${snap.waiting.length} waiting`,
  ];
  for (const holder of snap.holders) {
    const age = holder.startedAt ? formatDuration(nowMs - holder.startedAt) : '?';
    lines.push(
      `  slot ${holder.slot}  pid ${holder.pid ?? '?'}  running ${age}  ${holder.label ?? ''}  (${holder.cwd ?? ''})`,
    );
  }
  snap.waiting.forEach((waiter, i) => {
    const age = waiter.queuedAt ? formatDuration(nowMs - waiter.queuedAt) : '?';
    lines.push(`  wait ${i + 1}  pid ${waiter.pid ?? '?'}  waiting ${age}  ${waiter.label ?? ''}`);
  });
  return `${lines.join('\n')}\n`;
}

export async function main(argv, io = {}) {
  const out = io.out ?? ((text) => process.stdout.write(text));
  const err = io.err ?? ((text) => process.stderr.write(text));
  const env = io.env ?? process.env;
  const options = parseQueueArgs(argv);
  if (options.help) {
    out(`${USAGE}\n`);
    return 0;
  }
  const { slots, warning } = resolveSlots(env);
  if (warning) err(`slice:queue: ${warning}\n`);
  if (options.status) {
    const snap = createQueue({ env, slots }).snapshot();
    out(options.json ? `${JSON.stringify(snap, null, 2)}\n` : formatStatus(snap));
    return 0;
  }
  if (options.command.length === 0) {
    err(`slice:queue: no command given\n${USAGE}\n`);
    return 1;
  }
  const [command, ...args] = options.command;
  return runQueued(command, args, {
    env,
    label: options.label,
    queue: createQueue({ env, slots }),
    ...io.run,
  });
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`slice:queue: ${error?.stack ?? error}\n`);
      process.exit(1);
    },
  );
}
