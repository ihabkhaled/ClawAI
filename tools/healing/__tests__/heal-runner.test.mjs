// The runner against a fake service, a fake ClawAI server and a hostile fake agent, in REAL containers with the
// same limits as a real run. The repository is a throwaway one in a temporary folder.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { readConfig } from '../heal-config.mjs';
import { runHeal, takeLock } from '../heal-runner.mjs';

// A leaked GIT_DIR once damaged a real configuration: none of them reaches these tests.
for (const name of Object.keys(process.env)) {
  if (name.startsWith('GIT_')) Reflect.deleteProperty(process.env, name);
}

// Any image with Node and a `node` user; the real one only adds the coding agent.
const NVMRC = fileURLToPath(new URL('../../../.nvmrc', import.meta.url));
const IMAGE = `node:${readFileSync(NVMRC, 'utf8').trim()}-bookworm-slim`;
const AGENT = fileURLToPath(new URL('fixtures/fake-agent.mjs', import.meta.url));
const SECRET = 'runner-secret-'.padEnd(40, 'x');
const ACCOUNT = 'account-credential-for-the-test';
const ID = 'c'.repeat(25);
const hasDocker =
  spawnSync('docker', ['image', 'inspect', IMAGE], { windowsHide: true }).status === 0;

const listen = async (handler) => {
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const [status, answer] = handler(request, body === '' ? null : JSON.parse(body));
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(answer));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  return { server, url: `http://127.0.0.1:${server.address().port}` };
};

describe('a repair run', { skip: hasDocker ? false : `docker or ${IMAGE} is missing` }, () => {
  let folder;
  let work;
  let service;
  let backend;
  let calls;
  let asked;
  let claim;
  let stop;

  const git = (...args) => {
    const run = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: work,
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };

  before(async () => {
    folder = mkdtempSync(join(tmpdir(), 'heal-'));
    work = join(folder, 'work');
    mkdirSync(join(work, 'tests', 'unit'), { recursive: true });
    writeFileSync(join(work, 'package.json'), '{"name":"target"}\n');
    writeFileSync(join(work, 'tests', 'unit', 'old.test.ts'), '// old\n');
    git('init', '--quiet');
    git('add', '.');
    git('commit', '--quiet', '--message', 'start');
    // Uncommitted and ignored files must never reach a container.
    writeFileSync(join(work, 'private-notes.txt'), 'not committed\n');
    service = await listen((request, body) => {
      calls.push({ path: request.url, body });
      if (request.headers.authorization !== `Service ${SECRET}`) return [401, {}];
      if (request.url.endsWith('/claim')) return [200, { fix: claim }];
      if (request.url.endsWith('/heartbeat')) return [200, { stop }];
      return [200, { state: body.outcome }];
    });
    backend = await listen((request, body) => {
      asked.push({ path: request.url, auth: request.headers.authorization, body });
      return [200, { ok: true }];
    });
  });

  after(() => {
    service.server.close();
    backend.server.close();
    rmSync(folder, { recursive: true, force: true });
  });

  beforeEach(() => {
    calls = [];
    asked = [];
    stop = false;
  });

  const config = (changes = {}) => ({
    ...readConfig(
      ['--max-usd', '1.50', '--model', 'cheap-model'],
      { INCIDENT_HEAL_TOKEN: SECRET, HEAL_SERVICE_URL: service.url, CLAW_TOKEN: ACCOUNT },
      folder,
    ),
    workspace: work,
    stateDir: join(folder, 'state'),
    backendOrigin: backend.url,
    image: IMAGE,
    agent: ['node', '/heal-script.mjs'],
    agentScript: AGENT,
    checks: [['node', '-e', "require('node:fs').readFileSync('src/fix.ts')"]],
    stopCheckMs: 500,
    ...changes,
  });
  const request = (mode) => {
    claim = {
      id: ID,
      claimToken: 'a'.repeat(64),
      leaseSeconds: 600,
      attempt: 1,
      limits: { maxUsdCents: 100, memoryMb: 512, cpus: 1, maxModelRequests: 2 },
      evidence: { component: 'edit_file', count: 9, samples: [{ message: `mode:${mode}` }] },
    };
  };
  const sent = () => calls.find((call) => call.path.endsWith('/result')).body;
  const head = () => `${git('rev-parse', 'HEAD')}${git('status', '--porcelain')}`;

  it('gives a hostile agent nothing: no network, no secret, no host, no root, and only a patch comes out', async () => {
    request('good');
    const start = head();

    const outcome = await runHeal(config());

    assert.deepEqual(outcome.problems, []);
    assert.equal(outcome.status, 'PREPARED');
    assert.equal(head(), start, 'the repository was not touched');
    assert.match(
      sent().summary,
      /^\S/,
      'a clean result has no empty first line in the review list',
    );
    assert.equal(existsSync(join(work, 'src')), false);
    const patch = readFileSync(outcome.patchPath, 'utf8');
    assert.match(patch, /\+export const fixed = true;/);
    // A reviewer can apply it: checked against the untouched repository, without changing it.
    git('apply', '--check', outcome.patchPath);
    const probes = JSON.parse(/^\+(\{"env".*)$/mu.exec(patch)[1]);
    assert.equal(probes.uid, 1000);
    assert.equal(probes.internet, 'unreachable');
    assert.equal(probes.host, 'unreachable');
    assert.equal(probes.address, 'unreachable');
    assert.equal(probes.dockerSocket, false);
    assert.equal(Number.parseInt(probes.capabilities, 16), 0);
    assert.equal(probes.systemWrite, 'refused');
    assert.equal(probes.memoryMax, String(512 * 1024 * 1024));
    const everything = JSON.stringify([probes.env, probes.args]);
    assert.equal(everything.includes(SECRET), false);
    assert.equal(everything.includes(ACCOUNT), false);
    // The only way out: allowed routes, the fixed model, the request limit, the credential added outside.
    assert.deepEqual(
      [probes.me, probes.files, probes.threads, probes.otherModel],
      [200, 403, 403, 403],
    );
    assert.deepEqual(probes.runs, [200, 200, 403]);
    assert.equal(asked.length, 3);
    assert.ok(asked.every((call) => call.auth === `Bearer ${ACCOUNT}`));
    // The effective cap is the lower of the runner's and the service's.
    assert.equal(probes.args[probes.args.indexOf('--max-spend') + 1], '1.00');
    assert.equal(sent().testsPassed, true);
  });

  it('refuses protected files, hooks, workflows, lockfiles, links and the healing tool, and says so', async () => {
    request('escape');

    const outcome = await runHeal(config());

    assert.equal(outcome.status, 'FAILED');
    const problems = outcome.problems.join(' ');
    for (const path of [
      '.git/hooks/pre-commit',
      '.github/workflows/evil.yml',
      'package.json',
      'src/.env',
      'src/hooks/post.ts',
      'src/link.ts',
      'tests/unit/healing/.husky/pre-commit',
      'tools/healing/heal-runner.mjs',
      'yarn.lock',
    ]) {
      assert.ok(problems.includes(path), path);
    }
    const patch = readFileSync(outcome.patchPath, 'utf8');
    const touched = [...patch.matchAll(/^diff --git (\S+)/gmu)].map((match) => match[1]);
    assert.deepEqual(touched, [
      'b/src/fix.ts',
      'b/src/probes.json',
      'b/tests/unit/healing/fix.test.ts',
    ]);
    assert.equal(sent().outcome, 'FAILED');
  });

  for (const [mode, problem] of [
    ['fail', /exit code 1/],
    ['no-test', /no test was written/],
    ['delete', /files were deleted/],
  ]) {
    it(`reports FAILED once, without a second try: ${mode}`, async () => {
      request(mode);

      const outcome = await runHeal(config());

      assert.equal(outcome.status, 'FAILED');
      assert.match(outcome.problems.join('; '), problem);
      assert.equal(calls.filter((call) => call.path.endsWith('/result')).length, 1);
      assert.equal(calls.filter((call) => call.path.endsWith('/claim')).length, 1);
    });
  }

  it('fails when the checks in the clean container fail', async () => {
    request('good');

    const outcome = await runHeal(config({ checks: [['node', '-e', 'process.exit(7)']] }));

    assert.match(outcome.problems.join('; '), /checks in a clean container failed \(7\)/);
    assert.equal(sent().testsPassed, false);
  });

  it('survives forged lines on the only way out of the container', async () => {
    request('forge');

    const outcome = await runHeal(config());

    assert.equal(outcome.status, 'PREPARED');
  });

  it('gives the request back at once when something breaks half way', async () => {
    request('good');
    const broken = {
      ready: async () => {},
      box: async () => {
        throw new Error('docker stopped');
      },
    };

    await assert.rejects(runHeal(config(), broken), /docker stopped/);

    assert.equal(sent().outcome, 'FAILED');
    assert.match(sent().summary, /docker stopped/);
  });

  it('removes a container a runner that died left behind', async () => {
    const left = `claw-heal-${'0'.repeat(16)}`;
    const docker = (...args) => spawnSync('docker', args, { encoding: 'utf8', windowsHide: true });
    assert.equal(docker('create', '--name', left, '--pull', 'never', IMAGE).status, 0);
    claim = null;

    await runHeal(config());

    assert.equal(docker('ps', '-a', '--filter', `name=${left}`, '-q').stdout.trim(), '');
  });

  it('kills a running container when an admin stops the request', async () => {
    request('sleep');
    stop = true;
    const started = Date.now();

    const outcome = await runHeal(config());

    assert.ok(Date.now() - started < 60_000);
    assert.match(outcome.problems.join('; '), /stopped by an admin/);
    const left = spawnSync('docker', ['ps', '-a', '--filter', 'name=claw-heal-', '-q'], {
      encoding: 'utf8',
      windowsHide: true,
    });
    assert.equal(left.stdout.trim(), '');
  });

  it('does nothing when there is no request', async () => {
    claim = null;

    const never = { ready: async () => {}, box: () => assert.fail('a container was started') };
    assert.deepEqual(await runHeal(config(), never), { status: 'IDLE' });
  });

  it('claims nothing and runs nothing without the container image', async () => {
    request('good');

    await assert.rejects(
      runHeal(config({ image: 'claw-healing-missing:none' })),
      /nothing runs outside it/,
    );
    assert.equal(calls.length, 0);
  });

  it('runs one at a time and takes over a lock of a process that is gone', async () => {
    const release = takeLock(join(folder, 'state'));
    await assert.rejects(runHeal(config()), /one request at a time/);
    assert.equal(calls.length, 0);
    release();
    writeFileSync(join(folder, 'state', 'runner.lock'), '999999999');

    takeLock(join(folder, 'state'))();
  });

  it('starts no container with a wrong token or a claim it does not understand', async () => {
    const never = { ready: async () => {}, box: () => assert.fail('a container was started') };
    request('good');
    await assert.rejects(runHeal(config({ token: 'w'.repeat(40) }), never), /401/);
    claim = { ...claim, id: '../../etc' };
    await assert.rejects(runHeal(config(), never), /does not understand/);
    request('good');
    claim = { ...claim, limits: undefined };
    await assert.rejects(runHeal(config(), never), /does not understand/);
  });
});
