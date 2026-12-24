import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

const read = (name) =>
  readFileSync(repoPath(`.github/workflows/${name}`), 'utf8').replaceAll('\r\n', '\n');
const caller = read('deploy-production.yml');
const attemptWorkflow = read('deploy-attempt.yml');
// The rollout contract is spread over the caller and the per-runner attempt.
const workflow = `${caller}\n${attemptWorkflow}`;

test('tracked Dockerfiles contain real instructions, not escaped newline text', () => {
  const dockerfiles = execFileSync('git', ['ls-files', 'apps/**/Dockerfile*'], {
    cwd: repoPath('.'),
    encoding: 'utf8',
  })
    .trim()
    .split(/\r?\n/u)
    .filter(Boolean);

  assert.ok(dockerfiles.length > 0, 'expected tracked application Dockerfiles');
  for (const dockerfile of dockerfiles) {
    const contents = readFileSync(repoPath(dockerfile), 'utf8');
    assert.doesNotMatch(contents, /\\n(?:COPY|RUN|FROM|WORKDIR|CMD|ENTRYPOINT)\b/u, dockerfile);
  }
});

test('deploy-production is reusable and manual, not triggered by normal CI completion', () => {
  assert.match(workflow, /on:\s*\n\s*workflow_call:\s*\n\s*inputs:\s*\n\s*target_sha:/u);
  assert.doesNotMatch(workflow, /workflow_run:/u);
});

test('deploy-production also supports manual exact-SHA deployment with the dispatch ref as default', () => {
  assert.match(workflow, /workflow_dispatch:\s*\n\s*inputs:\s*\n\s*target_sha:/u);
  assert.match(workflow, /target_sha:[\s\S]*?required:\s*false/u);
  assert.match(workflow, /inputs\.target_sha \|\| github\.sha/u);
  assert.match(workflow, /Target production SHA: \$TARGET_SHA/u);
});

test('deploy-production deploys the exact caller or manual SHA, not an unpinned main checkout', () => {
  assert.match(workflow, /TARGET_SHA:[^\n]*inputs\.target_sha/u);
  assert.match(workflow, /deploy-prod\.sh '\$TARGET_SHA'/u);
  // Never a plain `git pull` or an unpinned `main` checkout on the server side.
  assert.doesNotMatch(workflow, /git pull(?!\S)/u);
});

test('deploy-production validates a manual target before interpolating it into SSH', () => {
  const validation = workflow.indexOf('^[0-9a-fA-F]{40}$');
  const ssh = workflow.indexOf('ssh -i ~/.ssh/deploy_key');
  assert.ok(validation >= 0, 'missing exact SHA validation');
  assert.ok(validation < ssh, 'target must be validated before SSH interpolation');
});

test('deploy-production declares the production environment', () => {
  assert.match(workflow, /environment:\s*production/u);
});

test('deploy-production reads exactly the five documented secrets', () => {
  for (const secret of [
    'PROD_HOST',
    'PROD_USER',
    'PROD_PORT',
    'PROD_SSH_PRIVATE_KEY',
    'PROD_SSH_KNOWN_HOSTS',
  ]) {
    assert.match(workflow, new RegExp(`secrets\\.${secret}\\b`, 'u'), `missing secrets.${secret}`);
  }
});

test('deploy-production never disables host key checking', () => {
  assert.doesNotMatch(workflow, /StrictHostKeyChecking=no/u);
  assert.match(workflow, /UserKnownHostsFile=~\/\.ssh\/known_hosts/u);
});

test('deploy-production retries only SSH connectivity failures with bounded backoff', () => {
  assert.match(workflow, /ConnectTimeout=20/u);
  assert.match(workflow, /retry_delays=\(10 20 40 60 90\)/u);
  assert.match(workflow, /for attempt in 1 2 3 4 5 6/u);
  assert.match(workflow, /ssh_status" -ne 255/u);
  assert.match(workflow, /CLAW_SSH_CONNECTED/u);
  assert.match(workflow, /grep -q 'CLAW_SSH_CONNECTED' "\$ssh_output"/u);
  assert.match(
    workflow,
    /Connection timed out\|Connection refused\|No route to host\|Could not resolve hostname/u,
  );
  assert.match(workflow, /deploy_status="\$ssh_status"/u);
  assert.match(workflow, /exit "\$deploy_status"/u);
  assert.doesNotMatch(workflow, /deploy-prod\.sh[^\n]*\|\|\s*true/u);
});

test('deploy-production keeps the deployment connection alive through silent phases', () => {
  // A deployment goes quiet during a long build. Without keepalives the flow is
  // idle from the network's point of view, and an idle flow gets dropped.
  const keepalives = [...workflow.matchAll(/ServerAliveInterval=30/gu)];
  const counts = [...workflow.matchAll(/ServerAliveCountMax=6/gu)];
  const sshCalls = [...workflow.matchAll(/ssh -i ~\/\.ssh\/deploy_key/gu)];
  assert.equal(keepalives.length, sshCalls.length, 'every ssh call needs ServerAliveInterval');
  assert.equal(counts.length, sshCalls.length, 'every ssh call needs ServerAliveCountMax');
});

test('deploy-production arms the remote orphan guard and bounds the remote lock wait', () => {
  assert.match(workflow, /CLAW_DEPLOY_ORPHAN_GUARD=1/u);
  assert.match(workflow, /CLAW_DEPLOY_LOCK_WAIT=600/u);
});

test('deploy-production reports a dropped transport as a transport failure, not an application failure', () => {
  assert.match(
    workflow,
    /client_loop: send disconnect\|packet_write_wait\|Timeout, server not responding/u,
  );
  assert.match(workflow, /The SSH transport dropped after the deployment started/u);
  assert.match(
    workflow,
    /Deployment failed after SSH connected; refusing to retry application failure/u,
  );
});

test('deploy-production serializes on a single concurrency group without cancelling in-flight runs', () => {
  assert.match(workflow, /concurrency:\s*\n\s*group:\s*clawai-production/u);
  assert.match(workflow, /cancel-in-progress:\s*false/u);
});

test('deploy-production cleans up SSH key material even on failure', () => {
  const cleanup = workflow.split('Clean up SSH material')[1] ?? '';
  assert.match(cleanup.split('run:')[0], /if:\s*always\(\)/u);
  assert.match(cleanup, /rm -rf ~\/\.ssh\/deploy_key ~\/\.ssh\/known_hosts/u);
});

test('deploy-production never prints the private key or known_hosts content', () => {
  assert.doesNotMatch(workflow, /echo.*SSH_PRIVATE_KEY/u);
  assert.doesNotMatch(workflow, /cat.*deploy_key/u);
});

test('deploy-production propagates the workflow URL and captures safe status on every outcome', () => {
  assert.match(workflow, /CLAW_DEPLOY_WORKFLOW_URL=/u);
  assert.match(workflow, /github\.server_url.*github\.repository.*github\.run_id/u);
  assert.match(workflow, /cat \.deploy\/status\.json/u);
  assert.match(workflow, /deployment-status\.json/u);
});

test('deploy-production always publishes a concise GitHub job summary', () => {
  const summary = workflow.split('Publish deployment summary')[1] ?? '';
  assert.match(summary.split('run:')[0], /if:\s*always\(\)/u);
  assert.match(summary, /GITHUB_STEP_SUMMARY/u);
  assert.match(summary, /Deployment status/u);
  assert.match(summary, /Production URL/u);
  assert.doesNotMatch(summary, /SSH_PRIVATE_KEY|CONTACT_SMTP_PASS|INTER_SERVICE_AUTH_TOKEN/u);
});

test('deploy-production tells the box which lane started the rollout', () => {
  // workflow_call defaults to auto (release.yml is the automatic lane);
  // workflow_dispatch defaults to manual (a human pressed deploy). The box
  // only obeys the automatic-deploy pause switch for the auto lane.
  assert.match(workflow, /workflow_call:[\s\S]*?trigger_source:[\s\S]*?default: auto/u);
  assert.match(workflow, /workflow_dispatch:[\s\S]*?trigger_source:[\s\S]*?default: manual/u);
  assert.match(workflow, /CLAW_DEPLOY_TRIGGER='\$TRIGGER_SOURCE'/u);
});

test('deploy-production constrains the trigger lane before interpolating it into SSH', () => {
  assert.match(workflow, /"\$TRIGGER_SOURCE" != "auto" && "\$TRIGGER_SOURCE" != "manual"/u);
  assert.match(workflow, /Trigger source must be 'auto' or 'manual'\./u);
});

test('deploy-production reports the trigger lane in the job summary', () => {
  assert.match(workflow, /\| Trigger \| \$TRIGGER_SOURCE \|/u);
});

test('production frontend uses the canonical Debian runtime required by Turbopack', () => {
  const frontendDockerfile = readFileSync(repoPath('apps/claw-frontend/Dockerfile'), 'utf8');
  assert.match(frontendDockerfile, /^FROM node:\$\{NODE_VERSION\}-bookworm-slim AS base$/mu);
  assert.doesNotMatch(frontendDockerfile, /^FROM node:\S*-alpine(?:\s|$)/mu);
});

test('deploy-production hands a never-connected failure to one new runner', () => {
  assert.match(caller, /first:[\s\S]*?handover: true/u);
  assert.match(
    caller,
    /second:[\s\S]*?needs: first\n\s*if: needs\.first\.outputs\.unreachable == 'true'/u,
  );
  assert.match(caller, /second:[\s\S]*?handover: false/u);
  assert.equal(
    [...caller.matchAll(/uses: \.\/\.github\/workflows\/deploy-attempt\.yml/gu)].length,
    2,
  );
  // Only the exhausted never-connected branch may mark the server unreachable.
  assert.equal([...attemptWorkflow.matchAll(/^\s*unreachable=true$/gmu)].length, 1);
  assert.match(attemptWorkflow, /after 6 attempts[^\n]*\n[^\n]*\n\s*unreachable=true/u);
  assert.match(attemptWorkflow, /"\$unreachable" == "true" && "\$HANDOVER" == "true"/u);
});

test('the attempt workflow cannot be started by hand and owns no concurrency group', () => {
  assert.doesNotMatch(attemptWorkflow, /workflow_dispatch|concurrency:/u);
});

/** The `run: |` script of the step that follows `marker`, without its YAML indent. */
const stepScript = (source, marker) => {
  const lines = source.split(marker)[1].split('run: |\n')[1].split('\n');
  const end = lines.findIndex((line) => line !== '' && !line.startsWith(' '.repeat(10)));
  return lines
    .slice(0, end === -1 ? lines.length : end)
    .map((line) => line.slice(10))
    .join('\n');
};

test('the verdict stays red unless an attempt proves it deployed', () => {
  assert.match(caller, /verdict:[\s\S]*?needs: \[first, second\]\n\s*if: always\(\)/u);
  const script = stepScript(caller, 'Require one attempt');
  const verdict = (FIRST_RESULT, FIRST_DEPLOYED, SECOND_RESULT, SECOND_DEPLOYED) => {
    try {
      execFileSync('bash', ['-c', script], {
        env: {
          ...process.env,
          FIRST_RESULT,
          FIRST_DEPLOYED,
          SECOND_RESULT,
          SECOND_DEPLOYED,
        },
        stdio: 'ignore',
      });
      return true;
    } catch {
      return false;
    }
  };
  assert.equal(verdict('success', 'true', 'skipped', ''), true);
  assert.equal(verdict('success', '', 'success', 'true'), true);
  assert.equal(verdict('success', '', 'success', ''), false, 'second lost its output');
  assert.equal(verdict('success', '', 'failure', ''), false);
  assert.equal(verdict('success', '', 'skipped', ''), false, 'first lost its output');
  assert.equal(verdict('failure', '', 'skipped', ''), false);
  assert.equal(verdict('cancelled', '', 'skipped', ''), false);
});

// Runs the real SSH step against a fake `ssh`, so the hand-over decision is exercised, not only read.
const runAttempt = (remote, handover = 'true') => {
  const dir = mkdtempSync(join(tmpdir(), 'claw-deploy-attempt-'));
  const fakes = [
    'sleep() { :; }',
    'ssh() {',
    '  case "${*: -1}" in *status.json) return 1 ;; esac',
    '  echo call >>calls',
    remote,
    '}',
  ].join('\n');
  try {
    let status = 0;
    try {
      execFileSync('bash', ['-c', `${fakes}\n${stepScript(attemptWorkflow, 'id: deploy\n')}`], {
        cwd: dir,
        env: {
          ...process.env,
          PROD_HOST: 'host.invalid',
          PROD_USER: 'deploy',
          PROD_PORT: '22',
          TARGET_SHA: 'a'.repeat(40),
          TRIGGER_SOURCE: 'auto',
          WORKFLOW_URL: 'https://github.com/o/r/actions/runs/1',
          HANDOVER: handover,
          GITHUB_OUTPUT: 'outputs',
        },
        stdio: 'ignore',
      });
    } catch (error) {
      status = error.status;
    }
    const lines = (name) =>
      existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim().split('\n') : [];
    return { status, calls: lines('calls').length, outputs: lines('outputs') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

const REFUSED = '  echo "ssh: connect to host h port 22: Connection timed out"; return 255';

test('a runner that never connects hands over after six tries, and only once', () => {
  assert.deepEqual(runAttempt(REFUSED), { status: 0, calls: 6, outputs: ['unreachable=true'] });
  assert.deepEqual(runAttempt(REFUSED, 'false'), { status: 255, calls: 6, outputs: [] });
});

test('a session lost or failed after it connected is never retried or handed over', () => {
  for (const [end, status] of [
    ['echo "client_loop: send disconnect: Connection reset by peer"; return 255', 255],
    ['echo "Connection closed by remote host"; return 255', 255],
    ['echo "Timeout, server h not responding."; return 255', 255],
    ['echo "health check failed: Connection refused"; return 1', 1],
  ]) {
    assert.deepEqual(runAttempt(`  echo CLAW_SSH_CONNECTED; ${end}`), {
      status,
      calls: 1,
      outputs: [],
    });
  }
});

test('only a successful deployment reports deployed', () => {
  assert.deepEqual(runAttempt('  echo CLAW_SSH_CONNECTED; return 0'), {
    status: 0,
    calls: 1,
    outputs: ['deployed=true'],
  });
});

test('the runbook re-runs only the failed jobs of a release run', () => {
  // A full re-run of release.yml finds the tip already released, skips the deploy and ends green.
  const runbook = readFileSync(
    repoPath('docs/11-runbooks/runbook-deploy-ssh-unreachable.md'),
    'utf8',
  );
  assert.match(runbook, /gh run rerun <run-id> --failed/u);
});
