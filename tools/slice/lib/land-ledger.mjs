// slice:land records progress through the ledger CLI (owned by another tool):
//   node tools/slice/ledger.mjs set <name> --state <STATE> [--pr <number>]
// The ledger resolves the slice head itself from the branch ref, so no sha is passed.
// The call goes through the injected runner. A ledger failure is a warning, never a failed land:
// the branch and the PR are already real by then.
import { fileURLToPath } from 'node:url';

import { excerpt } from './land-runner.mjs';

export const LEDGER_SCRIPT = fileURLToPath(new URL('../ledger.mjs', import.meta.url));
export const STATE_LANDED_BRANCH = 'LANDED_BRANCH';
export const STATE_PR_OPEN = 'PR_OPEN';
export const STATE_MERGED = 'MERGED';

export async function ledgerSet({ run, cwd, env, name, state, pr, log, script = LEDGER_SCRIPT }) {
  const args = [script, 'set', name, '--state', state];
  if (pr !== undefined) args.push('--pr', String(pr));
  const r = await run('node', args, { cwd, env });
  if (r.status !== 0) {
    log(
      `warning: ledger update ${state} failed (exit ${String(r.status)}): ${excerpt(r.stderr || r.stdout, 4)}`,
    );
    return false;
  }
  log(`ledger: ${name} ${state}${pr === undefined ? '' : ` #${String(pr)}`}`);
  return true;
}
