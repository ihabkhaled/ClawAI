// The price floor of scripts/deploy-prod.sh: no image that cannot fence a newer deep research price rule is
// deployed or rolled back to. The whole-deployer scenarios are in deploy-prod-rollback-e2e.sh.
import '../lib/test-git-env.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';

import { parse } from 'yaml';

import { repoPath } from '../lib/repo.mjs';

const gitBash = 'C:/Program Files/Git/bin/bash.exe';
const bashBinary = process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash';
const read = (file) => readFileSync(repoPath(file), 'utf8').replaceAll('\r\n', '\n');
const script = read('scripts/deploy-prod.sh');
const LABEL = 'claw.deep-research.price-rules';

// A git hook exports these; a throwaway repository must never reach the real one through them.
const cleanEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
);

function bashFunction(name) {
  const start = script.indexOf(`\n${name}() {`);
  assert.ok(start > -1, `${name} is missing from deploy-prod.sh`);
  return script.slice(start + 1, script.indexOf('\n}\n', start) + 2);
}

function assignment(name) {
  const line = script.split('\n').find((entry) => entry.startsWith(`${name}=`));
  assert.ok(line, `${name} is missing from deploy-prod.sh`);
  return line;
}

const FLOOR_SERVICES = assignment('PRICE_FLOOR_SERVICES').split('"')[1].split(' ');

/** Runs real deployer functions; `die` exits 1 and `docker` is whatever the case says. */
function runFloor(body, { cwd, docker = 'return 1' } = {}) {
  const source = [
    'set -Eeuo pipefail',
    'log() { printf "%s\\n" "$*"; }',
    'err() { printf "%s\\n" "$*" >&2; }',
    'die() { err "$*"; exit 1; }',
    assignment('PRICE_FLOOR_LABEL'),
    assignment('PRICE_FLOOR_SERVICES'),
    'PRICE_FLOOR_STRICT=1 PRICE_FLOOR_NEWER_RULE=0 ROLLBACK_TAG=claw-rollback',
    ...[
      'compose_defines_service',
      'price_floor_files',
      'price_rules_of_commit',
      'assert_price_floor_target',
      'set_price_floor_strictness',
      'image_price_rules',
      'assert_price_floor_running',
      'usable_rollback_image',
      'image_repository',
      'image_id',
      'choose_rollback_image',
    ].map(bashFunction),
    `docker() { ${docker}; }`,
    body,
  ].join('\n');
  const result = spawnSync(bashBinary, ['-c', source], { cwd, encoding: 'utf8', env: cleanEnv });
  return {
    status: result.status,
    output: `${result.stdout}${result.stderr}`.replaceAll('\r', ''),
  };
}

const FILES = {
  'auth-service': [
    'apps/claw-auth-service/Dockerfile',
    'apps/claw-auth-service/src/modules/deep-research-allowance/constants/deep-research-price-policy.constants.ts',
  ],
  'research-service': [
    'apps/claw-research-service/Dockerfile',
    'apps/claw-research-service/src/modules/deep-research/constants/deep-price-policy.constants.ts',
  ],
  'chat-service': [
    'apps/claw-chat-service/Dockerfile',
    'apps/claw-chat-service/src/modules/chat-messages/utilities/deep-research-funding.utility.ts',
  ],
};

function git(cwd, ...args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', env: cleanEnv });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function write(dir, file, content) {
  mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  writeFileSync(path.join(dir, file), content);
}

/** A repository with `before` (no labels), `floor` (labels and fences) and whatever a case adds. */
function withRepository(run) {
  const dir = mkdtempSync(path.join(tmpdir(), 'claw-price-floor-'));
  try {
    git(dir, 'init', '--quiet');
    git(dir, 'config', 'user.email', 'floor@example.invalid');
    git(dir, 'config', 'user.name', 'price floor');
    git(dir, 'config', 'commit.gpgsign', 'false');
    git(dir, 'config', 'core.autocrlf', 'false');
    const commit = (rules, { fences = true, message = 'c' } = {}) => {
      for (const [dockerfile, fence] of Object.values(FILES)) {
        const label = rules ? `LABEL ${LABEL}="${rules}"\n` : '';
        write(dir, dockerfile, `FROM scratch\n${label}`);
        if (fences) write(dir, fence, '// fence\n');
        else rmSync(path.join(dir, fence), { force: true });
      }
      git(dir, 'add', '-A');
      git(dir, 'commit', '--quiet', '--no-verify', '--allow-empty', '-m', message);
      return git(dir, 'rev-parse', 'HEAD');
    };
    write(
      dir,
      'compose.yml',
      `services:\n${[...FLOOR_SERVICES, 'web'].map((name) => `  ${name}:\n    image: x\n`).join('')}`,
    );
    const before = commit('', { fences: false, message: 'before' });
    const fenced = commit('', { message: 'fences' });
    const floor = commit('1', { message: 'floor' });
    run({ dir, commit, before, fenced, floor });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const target = (floorCommit, sha) =>
  `PRICE_FLOOR_COMMIT=${floorCommit} COMPOSE_SNAPSHOT=compose.yml\nassert_price_floor_target ${sha}\necho "newer=$PRICE_FLOOR_NEWER_RULE"`;

test('each image declares the price rules its code implements', () => {
  const enumSource = read('packages/shared-types/src/enums/deep-research-pricing.enum.ts');
  const authSource = read(FILES['auth-service'][1]);
  const authList = /IMPLEMENTED_PRICE_POLICIES[^=]*=\s*\[([^\]]*)\]/u.exec(authSource)[1];
  const authRules = [...authList.matchAll(/DeepResearchPricePolicyVersion\.(\w+)/gu)].map(
    ([, member]) => new RegExp(`${member} = (\\d+)`, 'u').exec(enumSource)[1],
  );
  const researchRules = /DEEP_IMPLEMENTED_PRICE_POLICIES[^=]*=\s*\[([^\]]*)\]/u
    .exec(read(FILES['research-service'][1]))[1]
    .split(',')
    .map((rule) => rule.trim())
    .filter(Boolean);
  // chat has no list: it refuses every rule above its base one.
  const chatBase = /DEEP_RESEARCH_BASE_PRICE_POLICY = (\d+)/u.exec(
    read('apps/claw-chat-service/src/modules/chat-messages/constants/deep-research.constants.ts'),
  )[1];
  const expected = {
    'auth-service': authRules.join(','),
    'research-service': researchRules.join(','),
    'chat-service': chatBase,
  };
  for (const [service, [dockerfile]] of Object.entries(FILES)) {
    const runner = read(dockerfile)
      .split(/^FROM /mu)
      .at(-1);
    const label = new RegExp(`^LABEL ${LABEL.replaceAll('.', '\\.')}="([0-9,]+)"$`, 'mu');
    assert.equal(label.exec(runner)?.[1], expected[service], `${dockerfile}, in the final stage`);
  }
});

test('the floor covers every production service built from those images, and nothing is missing', () => {
  const { services } = parse(read('docker/docker-compose.prod.services.yml'), { merge: true });
  const built = Object.entries(services)
    .filter(([, service]) =>
      Object.values(FILES).some(([dockerfile]) => dockerfile === service.build?.dockerfile),
    )
    .map(([name]) => name);
  assert.deepEqual(built.toSorted(), FLOOR_SERVICES.toSorted());
  for (const name of FLOOR_SERVICES) {
    const files = runFloor(`price_floor_files ${name}`).output.split(' ');
    const sharesResearchImage = name.startsWith('research-');
    assert.deepEqual(files, FILES[sharesResearchImage ? 'research-service' : name]);
    for (const file of files) assert.ok(existsSync(repoPath(file)), file);
  }
});

test('the floor commit is in this history and holds the fences', () => {
  const floor = assignment('PRICE_FLOOR_COMMIT').split('"')[1];
  git(repoPath(), 'merge-base', '--is-ancestor', floor, 'HEAD');
  for (const [, fence] of Object.values(FILES))
    git(repoPath(), 'cat-file', '-e', `${floor}:${fence}`);
});

test('a target passes only with the floor commit, the label and the fence file', () => {
  withRepository(({ dir, commit, before, fenced, floor }) => {
    const ok = runFloor(target(fenced, floor), { cwd: dir });
    assert.equal(ok.status, 0, ok.output);
    assert.match(ok.output, /newer=0/u);

    const older = runFloor(target(fenced, before), { cwd: dir });
    assert.equal(older.status, 1);
    assert.match(older.output, /does not contain/u);

    const unlabelled = runFloor(target(fenced, fenced), { cwd: dir });
    assert.equal(unlabelled.status, 1);
    assert.match(unlabelled.output, /has no claw\.deep-research\.price-rules label/u);

    const unknownFloor = runFloor(target('0'.repeat(40), floor), { cwd: dir });
    assert.equal(unknownFloor.status, 1, 'a floor commit nobody has refuses, never passes');

    const reverted = commit('1', { fences: false });
    const refused = runFloor(target(fenced, reverted), { cwd: dir });
    assert.equal(refused.status, 1);
    assert.match(refused.output, /would not fence a newer price rule/u);

    const newer = runFloor(target(fenced, commit('1,2')), { cwd: dir });
    assert.match(newer.output, /newer=1/u);
  });
});

test('the override for an operator rollback skips none of it', () => {
  const body = bashFunction('assert_price_floor_target') + bashFunction('usable_rollback_image');
  assert.doesNotMatch(body, /\$\{?CLAW_DEPLOY/u);
  const main = bashFunction('main');
  const order = [
    'assert_price_floor_target "$new_sha"',
    'git checkout --detach',
    'assert_price_floor_running\n',
    'snapshot_rollback_images\n',
    'build_services',
  ].map((step) => main.indexOf(step));
  assert.ok(
    order.every((at, index) => at > -1 && (index === 0 || at > order[index - 1])),
    String(order),
  );
  // Called on every path, never inside the ordering guard the override opens.
  assert.match(main, /^ {2}assert_price_floor_target "\$new_sha"$/mu);
  assert.match(main, /^ {2}assert_price_floor_running$/mu);
});

test('an unlabelled image is a rollback target only until a labelled release is recorded', () => {
  withRepository(({ dir, fenced, floor }) => {
    const strictness = (sha) =>
      runFloor(`set_price_floor_strictness "${sha}"; echo "strict=$PRICE_FLOOR_STRICT"`, {
        cwd: dir,
      }).output;
    assert.match(strictness(floor), /strict=1/u);
    assert.match(strictness(fenced), /strict=0/u);
    assert.match(strictness(''), /strict=1/u, 'an unknown previous release counts as labelled');
  });
});

// `old-*` images have no label, `new-*` ones do.
const FAKE_DAEMON = `
  case "$1 $2" in
    'image inspect')
      case "\${!#}" in *missing*) return 1 ;; esac
      case "$4" in
        *price-rules*) case "\${!#}" in new-*) printf '1\\n' ;; *) printf '\\n' ;; esac ;;
        *) case "\${!#}" in *:claw-rollback) printf '%s\\n' "$KEPT" ;; *:*|claw-*) printf '%s\\n' "$LATEST" ;; *) printf '%s\\n' "\${!#}" ;; esac ;;
      esac ;;
    'inspect --format') printf '%s\\n' "$RUNNING" ;;
  esac
  return 0`;

const choose = (floor, extra = '') =>
  `KEPT=\${KEPT:-new-kept} LATEST=\${LATEST:-old-latest}\n${extra}\nchoose_rollback_image claw-auth-service old-healthy old-running ${floor}\necho "choice=$ROLLBACK_CHOICE"`;

test('rollback never picks an unlabelled image for a floor service', () => {
  const run = (body) => runFloor(body, { docker: FAKE_DAEMON }).output;
  assert.match(run(choose(1)), /choice=new-kept/u, 'healthy and unlabelled is passed over');
  assert.match(run(choose(0)), /choice=old-healthy/u, 'other services are not filtered');
  assert.match(run(choose(1, 'PRICE_FLOOR_STRICT=0')), /choice=old-healthy/u);
  const none = run(choose(1, 'KEPT=old-kept'));
  assert.match(none, /choice=\n/u);
  assert.match(none, /no previous image to go back to/u);
});

test('a release that can start a newer rule is refused while an unlabelled image runs', () => {
  withRepository(({ dir }) => {
    const gate = (image, { newer = 1, compose = 'echo ctr-1' } = {}) =>
      runFloor(
        `compose() { ${compose}; }\nRUNNING=${image} COMPOSE_SNAPSHOT=compose.yml PRICE_FLOOR_NEWER_RULE=${newer}\nassert_price_floor_running\necho passed`,
        { cwd: dir, docker: FAKE_DAEMON },
      );
    const old = gate('old-1');
    assert.equal(old.status, 1);
    assert.match(
      old.output,
      /: auth-service research-service research-worker research-browser chat-service\./u,
    );
    assert.match(gate('new-1').output, /passed/u);
    assert.match(gate('old-1', { newer: 0 }).output, /passed/u);
    assert.match(gate("''").output, /price floor/u, 'an unreadable container counts as old');
    assert.equal(gate('new-1', { compose: 'return 1' }).status, 1, 'no listing, no release');
  });
});
