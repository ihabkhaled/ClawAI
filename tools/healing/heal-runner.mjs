// Claims ONE fix request from incident-service, lets the ClawAI headless agent write and test a repair inside a
// throwaway container, and offers the result as a patch file for a person to review. It never applies the patch,
// never writes to git, never loops and never retries. Runbook: docs/11-runbooks/runbook-self-healing.md.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { isMain } from '../lib/repo.mjs';

import {
  ALLOWED_TOOLS,
  IMAGE,
  LEASE_MARGIN_SECONDS,
  MAX_TURNS,
  readConfig,
  STOP_CHECK_MS,
  TEST_FOLDER,
  UsageError,
  WRITE_DENY,
  WRITE_SCOPE,
} from './heal-config.mjs';
import { prepareBoxes, runInBox } from './heal-container.mjs';
import { archiveHead } from './heal-git.mjs';
import { compare, makePatch, readTar } from './heal-patch.mjs';
import { buildPrompt } from './heal-prompt.mjs';

// invariant(protocol): the service refuses a longer summary or more files
const SUMMARY_MAX = 3500;
const FILES_MAX = 50;
// invariant(protocol): the service accepts only these characters in a file name
const REPORTABLE = /^[\w.@()[\]/-]{1,200}$/u;
const REQUEST_TIMEOUT_MS = 30_000;
// invariant(security): this many unanswered stop checks in a row end the run
const STOP_CHECK_FAILURES = 3;
const WORK = '/home/node/work';

async function post(config, path, body) {
  const response = await fetch(`${config.serviceUrl}/api/v1/internal/incident-fixes/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Service ${config.token}` },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw Object.assign(new Error(`the service answered ${response.status} to ${path}`), {
      status: response.status,
    });
  }
  return response.json();
}

const whole = (value) => Number.isInteger(value) && value > 0;

function validClaim(fix) {
  const limits = fix?.limits ?? {};
  return (
    /^[a-z0-9]{20,64}$/.test(fix?.id) &&
    /^[\da-f]{64}$/.test(fix.claimToken) &&
    whole(fix.leaseSeconds) &&
    [limits.maxUsdCents, limits.memoryMb, limits.cpus, limits.maxModelRequests].every(whole) &&
    typeof fix.evidence === 'object' &&
    fix.evidence !== null
  );
}

export function agentArguments(config, maxUsd, maxSeconds) {
  return [
    ...['--prompt-file', '-'],
    ...['--workspace', WORK],
    ...['--model', config.model],
    ...(config.provider === undefined ? [] : ['--provider', config.provider]),
    ...['--output-format', 'json'],
    ...['--permission-mode', 'autonomous-scoped'],
    ...['--allow-tools', ALLOWED_TOOLS],
    ...['--write-scope', WRITE_SCOPE.join(',')],
    ...['--write-deny', WRITE_DENY.join(',')],
    // The container is the sandbox: it has no network, no host folder and no credential.
    ...['--max-spend', maxUsd],
    ...['--max-turns', MAX_TURNS],
    // No automatic continuation: one request is one attempt.
    ...['--auto-continue', '0'],
    ...['--max-duration', String(maxSeconds)],
    ...config.checks.flatMap((check, index) => [
      '--done-check',
      `check${index}=${check.join(' ')}`,
    ]),
  ];
}

/** Aborts `controller` when an admin stopped the request, or when the service cannot be asked. */
function watchForStop(config, fix, controller) {
  let failures = 0;
  const timer = setInterval(async () => {
    try {
      const { stop } = await post(config, `${fix.id}/heartbeat`, { claimToken: fix.claimToken });
      failures = 0;
      if (stop !== false) controller.abort();
    } catch {
      failures += 1;
      if (failures >= STOP_CHECK_FAILURES) controller.abort();
    }
  }, config.stopCheckMs ?? STOP_CHECK_MS);
  return () => clearInterval(timer);
}

/** Why the attempt cannot be offered for review; empty when it can. */
export function problemsOf({ stopped, agentCode, checkCode, changed, deleted, refused }) {
  return [
    stopped ? 'stopped by an admin, or the service could not be asked' : null,
    agentCode === 0 ? null : `the agent ended with exit code ${String(agentCode)}`,
    checkCode === 0
      ? null
      : checkCode === null
        ? 'the checks in a clean container did not run'
        : `the checks in a clean container failed (${String(checkCode)})`,
    changed.length === 0 ? 'nothing was changed' : null,
    refused.length === 0
      ? null
      : `REFUSED, left out of the patch (protected or outside src/ and tests/): ${refused.slice(0, 20).join(', ')}`,
    deleted.length === 0 ? null : `files were deleted: ${deleted.join(', ')}`,
    changed.some((path) => path.startsWith(`${TEST_FOLDER}/`))
      ? null
      : `no test was written under ${TEST_FOLDER}/`,
    changed.length <= FILES_MAX ? null : `more than ${FILES_MAX} files changed`,
  ].filter((problem) => problem !== null);
}

/** One runner per checkout. A lock left by a process that is gone is taken over. */
export function takeLock(stateDir, pid = process.pid) {
  const lock = join(stateDir, 'runner.lock');
  mkdirSync(stateDir, { recursive: true });
  const write = () => writeFileSync(lock, String(pid), { flag: 'wx' });
  try {
    write();
  } catch {
    const holder = Number(readFileSync(lock, 'utf8'));
    let alive = true;
    try {
      process.kill(holder, 0);
    } catch (error) {
      alive = error.code !== 'ESRCH';
    }
    if (alive) throw new UsageError('another runner is working here: one request at a time');
    rmSync(lock);
    write();
  }
  return () => rmSync(lock, { force: true });
}

/** The agent's container, then a second clean one without any way out that proves the patch. */
async function attempt(config, fix, box, signal) {
  const source = archiveHead(config.workspace, ['--prefix=input/']);
  const total = Math.max(120, fix.leaseSeconds - LEASE_MARGIN_SECONDS);
  const agentSeconds = Math.floor(total * 0.75);
  const maxUsd = Math.min(Number(config.maxUsd), fix.limits.maxUsdCents / 100).toFixed(2);
  const shared = { source, limits: fix.limits, image: config.image, signal };
  const agent = await box({
    ...shared,
    job: {
      input: buildPrompt(fix.evidence),
      script: config.agentScript,
      commands: [[...config.agent, ...agentArguments(config, maxUsd, agentSeconds)]],
      maxSeconds: agentSeconds + 60,
    },
    brokered: {
      backendOrigin: config.backendOrigin,
      auth: config.auth,
      model: config.model,
      provider: config.provider,
      maxModelRequests: fix.limits.maxModelRequests,
    },
    collect: true,
  });
  const before = readTar(source);
  // Nothing handed back (the container was stopped early): nothing changed.
  const after = agent.tar === null ? before : readTar(agent.tar);
  const { allowed, refused } = compare(before, after);
  const deleted = allowed.filter((path) => !after.has(path));
  const written = allowed.filter((path) => after.has(path));
  const patch = written.length === 0 ? Buffer.alloc(0) : makePatch(before, after, allowed);
  const checked =
    written.length === 0 || signal.aborted
      ? { code: null, output: 'the checks did not run' }
      : await box({
          ...shared,
          job: {
            commands: config.checks,
            files: written.map((path) => [path, after.get(path).data.toString('base64')]),
            maxSeconds: total - agentSeconds,
          },
          brokered: null,
          collect: false,
        });
  return { agent, checked, patch, changed: allowed, deleted, refused, maxUsd };
}

/** A run that broke half way says so at once: a claim held until it runs out would stop every other one. */
async function attemptOrGiveBack(config, fix, box, signal) {
  try {
    return await attempt(config, fix, box, signal);
  } catch (error) {
    const summary = `the runner broke before it could finish: ${error.message}`;
    await post(config, `${fix.id}/result`, {
      claimToken: fix.claimToken,
      outcome: 'FAILED',
      testsPassed: false,
      summary: summary.slice(0, SUMMARY_MAX),
      changedFiles: [],
    }).catch(() => {});
    throw error;
  }
}

export async function runHeal(config, { box = runInBox, ready = prepareBoxes } = {}) {
  const release = takeLock(config.stateDir);
  try {
    // Before claiming: without Docker and the image nothing runs, on this computer or anywhere else.
    await ready(config.image).catch((error) => {
      throw new UsageError(
        `no container to run in (${error.message}). Start Docker and run --build-image: nothing runs outside it`,
      );
    });
    const { fix } = await post(config, 'claim', { runnerId: config.runnerId });
    if (fix === null) return { status: 'IDLE' };
    if (!validClaim(fix))
      throw new Error('the service sent a claim this runner does not understand');
    const controller = new AbortController();
    const unwatch = watchForStop(config, fix, controller);
    let result;
    try {
      result = await attemptOrGiveBack(config, fix, box, controller.signal);
    } finally {
      unwatch();
    }
    const problems = problemsOf({
      stopped: controller.signal.aborted,
      agentCode: result.agent.code,
      checkCode: result.checked.code,
      changed: result.changed,
      deleted: result.deleted,
      refused: result.refused,
    });
    const prepared = problems.length === 0;
    const base = join(config.stateDir, `${fix.id}-${fix.attempt}`);
    const patchPath = `${base}.patch`;
    // Written before the answer is sent: if sending fails, the outcome is still on disk.
    writeFileSync(patchPath, result.patch);
    writeFileSync(`${base}.tests.txt`, result.checked.output);
    writeFileSync(
      `${base}.json`,
      JSON.stringify(
        {
          id: fix.id,
          attempt: fix.attempt,
          maxUsd: result.maxUsd,
          modelCalls: result.agent.modelCalls,
          refusedRequests: result.agent.refused,
          changed: result.changed,
          refusedFiles: result.refused,
          problems,
          agentOutput: result.agent.output,
        },
        null,
        2,
      ),
    );
    const outcome = {
      status: prepared ? 'PREPARED' : 'FAILED',
      id: fix.id,
      changed: result.changed,
      problems,
      patchPath,
    };
    try {
      const answer = await post(config, `${fix.id}/result`, {
        claimToken: fix.claimToken,
        outcome: outcome.status,
        testsPassed: result.checked.code === 0,
        summary: [problems.join('; '), result.agent.output.slice(-SUMMARY_MAX)]
          .filter(Boolean)
          .join('\n')
          .slice(0, SUMMARY_MAX),
        changedFiles: result.changed.filter((path) => REPORTABLE.test(path)).slice(0, FILES_MAX),
      });
      return { ...outcome, state: answer.state };
    } catch (error) {
      // The request was rejected or ran out of time meanwhile: the service keeps its own decision.
      if (error.status !== 409) throw error;
      return { ...outcome, status: 'FAILED', state: 'CLOSED_BY_THE_SERVICE' };
    }
  } finally {
    release();
  }
}

/** Builds the image from the committed coding agent. The only step with a network, and it runs no agent. */
function buildImage(root) {
  const workspace = resolve(root, 'apps', 'claw-coding-agent');
  const dockerfile = fileURLToPath(new URL('Dockerfile', import.meta.url));
  const context = archiveHead(workspace, [`--add-file=${dockerfile}`]);
  return new Promise((done) => {
    const node = `NODE_VERSION=${readFileSync(resolve(root, '.nvmrc'), 'utf8').trim()}`;
    const child = spawn('docker', ['build', '--build-arg', node, '--tag', IMAGE, '-'], {
      stdio: ['pipe', 'inherit', 'inherit'],
      windowsHide: true,
    });
    child.on('error', () => done(1));
    child.on('close', done);
    child.stdin.end(context);
  });
}

async function main() {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  try {
    const argv = process.argv.slice(2);
    if (argv.length === 1 && argv[0] === '--build-image') {
      process.exitCode = await buildImage(root);
      return;
    }
    const config = readConfig(argv, process.env, root);
    // Secrets stay in this process's memory only, so no program started from here can inherit them.
    for (const name of ['INCIDENT_HEAL_TOKEN', 'CLAW_TOKEN', 'CLAW_PASSWORD', 'CLAW_EMAIL']) {
      Reflect.deleteProperty(process.env, name);
    }
    const outcome = await runHeal(config);
    process.stdout.write(`${JSON.stringify(outcome, null, 2)}\n`);
    process.exitCode = outcome.status === 'FAILED' ? 1 : 0;
  } catch (error) {
    process.stderr.write(`heal-runner: ${error.message}\n`);
    process.exitCode = error instanceof UsageError ? 2 : 1;
  }
}

if (isMain(import.meta.url)) {
  await main();
}
