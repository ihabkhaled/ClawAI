#!/usr/bin/env node
// Pre-push gate. Called by .husky/pre-push after uncommitted work is parked, so
// the working tree is exactly HEAD. It validates the tree of EVERY ref being
// pushed — read from the ref list git writes to stdin — not just HEAD.
//
// Before any gate, the security step (tools/security/pre-push-security.mjs,
// rules/69) judges what is being pushed and is never skipped by a receipt:
// gitleaks over the outgoing commits, npm audit over every dependency, and
// SHA-pinned workflow actions. So is the downgrade check
// (tools/deps/no-downgrade.mjs, rules/70) over the same pushed ranges.
//
// For the checked-out tree it runs, skipping only what a matching receipt
// proves already ran (rules/34):
//   1. knowledge integrity  (knowledge:verify + audit:check)
//   2. root-invariant checks (lockfile, ESLint config, tsconfig, tooling tests)
//   3. typecheck of workspaces that depend on a changed shared package
//   4. tests of directly changed workspaces (`vitest related` where possible)
//   5. build of directly changed workspaces
// A pushed ref whose tree is NOT checked out cannot be gated here; it passes
// only when receipts cover every one of those gates for its tree.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

import {
  computeAffected,
  loadWorkspaces,
  planGate,
  runGate,
  runRootChecks,
} from '../affected/index.mjs';
import { downgradeProblem } from '../deps/no-downgrade.mjs';
import { parsePrePushRefs, resolveDefaultBase, treeOf } from '../lib/git.mjs';
import { dropHookGitEnv } from '../lib/hook-git-env.mjs';
import { isMain } from '../lib/repo.mjs';
import { runPrePushSecurity } from '../security/pre-push-security.mjs';
import { runCiParity } from './ci-parity.mjs';
import { receiptCovers } from './receipt.mjs';
import { healDependencies, healGenerated, pushRanges, qaEvidenceProblem } from './self-heal.mjs';

const GATES = [
  ['lint', {}],
  ['typecheck', { kinds: ['dependent'] }],
  ['test', { related: true }],
  ['build', {}],
];

function readStdin() {
  if (process.stdin.isTTY) return '';
  try {
    return readFileSync(0, 'utf8');
  } catch {
    // No stdin attached (a manual run): validate HEAD below.
    return '';
  }
}

function runNode(script, args) {
  try {
    execFileSync(process.execPath, [script, ...args], { stdio: 'inherit' });
    return true;
  } catch {
    return false;
  }
}

/** Every gate this ref needs, with the scope a receipt would have to cover. */
export function requiredGates(result, workspaces) {
  return [
    { gate: 'knowledge', scope: ['repo'] },
    { gate: 'root', scope: ['repo'] },
    ...GATES.map(([gate, options]) => ({
      gate,
      options,
      scope: planGate(gate, result, workspaces, options).scope,
    })),
  ];
}

async function gateCheckedOutTree(tree, result) {
  const workspaces = loadWorkspaces();
  for (const { gate, scope, options } of requiredGates(result, workspaces)) {
    if (receiptCovers(tree, gate, scope)) {
      console.log(
        `pre-push ${gate}: skipped — receipt covers tree ${tree.slice(0, 12)} (rules/34)`,
      );
      continue;
    }
    console.log(`pre-push ${gate}:`);
    let ok;
    if (gate === 'knowledge') {
      ok =
        runNode('tools/knowledge/verify.mjs', []) && runNode('tools/audit/index.mjs', ['--check']);
    } else if (gate === 'root') {
      ok = await runRootChecks(result.files, { tooling: true });
    } else {
      ({ ok } = await runGate(gate, result, options));
    }
    if (!ok) {
      console.error(`✖ pre-push ${gate} failed`);
      return false;
    }
  }
  return true;
}

function missingReceipts(tree, result) {
  return requiredGates(result, loadWorkspaces())
    .filter(({ gate, scope }) => !receiptCovers(tree, gate, scope))
    .map(({ gate }) => gate);
}

export async function prePush(stdinText, { security = runPrePushSecurity } = {}) {
  const refs = parsePrePushRefs(stdinText);
  const targets = refs.length > 0 ? refs : [{ localRef: 'HEAD', localSha: 'HEAD' }];
  const base = resolveDefaultBase();
  const headTree = treeOf('HEAD');
  const gated = new Set();

  // Deterministic fixes first (ADR-202): commit them through the hooks, then stop once.
  if (targets.some((ref) => treeOf(ref.localSha) === headTree)) {
    const healed = [];
    if (!receiptCovers(headTree, 'knowledge', ['repo']))
      healed.push(['generated files', healGenerated()]);
    healed.push(['dependency pins', healDependencies()]);
    const made = healed.filter(([, sha]) => sha);
    if (made.length > 0) {
      for (const [what, sha] of made)
        console.error(`pre-push: AUTO-FIX committed ${sha} (${what}).`);
      console.error(
        'pre-push: run `git push` again - git cannot add a commit to a push already in flight.',
      );
      return false;
    }
  }
  const ranges = pushRanges(targets, base);
  const qaProblem = qaEvidenceProblem(ranges);
  if (qaProblem) {
    console.error(`✖ pre-push: ${qaProblem}`);
    return false;
  }
  const downgrade = downgradeProblem(ranges);
  if (downgrade) {
    console.error(`✖ pre-push: ${downgrade}`);
    return false;
  }
  if (!security(ranges)) {
    console.error('✖ pre-push security failed (rules/69): fix it, then push again');
    return false;
  }

  for (const ref of targets) {
    const tree = treeOf(ref.localSha);
    if (gated.has(tree)) continue;
    const result = computeAffected(base, { head: ref.localSha });
    console.log(
      `pre-push: ${ref.localRef} (${ref.localSha.slice(0, 12)}) vs ${base} — ${result.changedFileCount} changed file(s)`,
    );

    if (tree !== headTree) {
      const missing = missingReceipts(tree, result);
      if (missing.length > 0) {
        console.error(
          `✖ ${ref.localRef} is not checked out, so its tree cannot be gated here ` +
            `(no receipt for: ${missing.join(', ')}). Check it out and push from there.`,
        );
        return false;
      }
      console.log(
        `pre-push: ${ref.localRef} fully covered by receipts for tree ${tree.slice(0, 12)}`,
      );
    } else if (!(await gateCheckedOutTree(tree, result))) {
      return false;
    }
    // GitHub jobs that install nothing, replayed in a clean export (the 'yaml' incident, rules/23).
    if (!runCiParity({ tree, mode: 'changed', base }).ok) {
      console.error('✖ pre-push ci-parity failed');
      return false;
    }
    gated.add(tree);
  }
  return true;
}

if (isMain(import.meta.url)) {
  // The gates run tests, and tests create repositories: none of them may inherit this hook's GIT_DIR.
  dropHookGitEnv();
  prePush(readStdin()).then(
    (ok) => process.exit(ok ? 0 : 1),
    (error) => {
      console.error(`✖ pre-push: ${error.message}`);
      process.exit(1);
    },
  );
}
