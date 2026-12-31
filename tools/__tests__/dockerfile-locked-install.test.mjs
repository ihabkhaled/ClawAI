// Every production image installs exactly what package-lock.json pins (ADR-246).
//
// Until 2026-11-30 every service image ran `npm install --legacy-peer-deps`
// with no lockfile in the build context, so each deploy resolved its own tree:
// production ran versions nobody had tested, CI had audited a different set,
// and two images patched libraries by hand with `npm pack`. These checks read
// the Dockerfiles, so a new or edited image cannot quietly go back.

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

import { repoPath } from '../lib/repo.mjs';

const read = (file) => readFileSync(repoPath(file), 'utf8').replaceAll('\r\n', '\n');
const json = (file) => JSON.parse(read(file));
const lock = json('package-lock.json');

const SERVICES = readdirSync(repoPath('apps'))
  .filter((app) => /^claw-(?:.+-service|frontend|convert-worker)$/u.test(app))
  .filter((app) => existsSync(repoPath(`apps/${app}/Dockerfile`)))
  .sort();
const BACKENDS = SERVICES.filter((app) => app !== 'claw-frontend');

/** Instructions only: comments dropped, `\` continuations folded onto one line. */
function instructions(source) {
  return source
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')
    .replaceAll(/\\\n/gu, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Stages in file order: `{ name, from, lines }`. */
function stages(app) {
  const result = [];
  for (const line of instructions(read(`apps/${app}/Dockerfile`))) {
    const from = /^FROM\s+(\S+)(?:\s+AS\s+(\S+))?/u.exec(line);
    if (from) result.push({ from: from[1], name: from[2] ?? from[1], lines: [] });
    else result.at(-1)?.lines.push(line);
  }
  return result;
}

const stageNamed = (app, name) => stages(app).find((stage) => stage.name === name);
/** A stage starts with everything the stages it is built `FROM` already did. */
function inheritedLines(app, stage) {
  const parent = stageNamed(app, stage.from);
  return parent ? [...inheritedLines(app, parent), ...stage.lines] : stage.lines;
}
const runLines = (stage) => stage.lines.filter((line) => line.startsWith('RUN '));
const ciCommands = (stage) =>
  runLines(stage).flatMap((line) =>
    line.split('&&').filter((command) => /\bnpm ci\b/u.test(command)),
  );
const selectedWorkspaces = (command) =>
  [...command.matchAll(/--workspace=(\S+)/gu)].map((match) => match[1]).sort();

function sharedClosure(app) {
  const found = new Set();
  const visit = (manifest, includeDev) => {
    const sections = { ...manifest.dependencies, ...(includeDev ? manifest.devDependencies : {}) };
    for (const name of Object.keys(sections)) {
      if (!name.startsWith('@claw/shared-')) continue;
      const directory = name.slice('@claw/'.length);
      if (found.has(directory)) continue;
      found.add(directory);
      visit(json(`packages/${directory}/package.json`), false);
    }
  };
  visit(json(`apps/${app}/package.json`), true);
  return found;
}

const builtPackages = (app) =>
  new Set(
    [
      ...read(`apps/${app}/Dockerfile`).matchAll(/packages\/(shared-[a-z-]+) && npm run build/gu),
    ].map((match) => match[1]),
  );

test('all 25 production images are checked', () => {
  assert.equal(SERVICES.length, 25, SERVICES.join(', '));
});

test('no production image resolves a dependency outside the lockfile', () => {
  const forbidden = [
    [/\bnpm\s+(?:install|i|add|update|pack|exec)\b/u, 'resolves versions itself'],
    [/\b(?:yarn|pnpm)\s+(?:add|install)\b/u, 'is a second package manager'],
    [/\bnpx\s+(?!--no-install\b)/u, 'npx downloads a missing package; use npx --no-install'],
    [/--legacy-peer-deps/u, 'strips transitive dependencies from the tree'],
    [/--no-package-lock|--no-save/u, 'installs something the lock does not record'],
  ];
  const violations = [];
  for (const app of SERVICES) {
    for (const stage of stages(app)) {
      for (const line of runLines(stage)) {
        for (const [pattern, why] of forbidden) {
          if (pattern.test(line)) violations.push(`${app} [${stage.name}] ${why}: ${line}`);
        }
      }
    }
  }
  assert.deepEqual(violations, [], violations.join('\n'));
});

test('every npm ci reads the committed lockfile and skips install scripts', () => {
  for (const app of SERVICES) {
    const installing = stages(app).filter((stage) => ciCommands(stage).length > 0);
    assert.ok(installing.length > 0, `${app} never runs npm ci`);
    for (const stage of installing) {
      const lines = inheritedLines(app, stage);
      const copied = lines.findIndex((line) => /^COPY\s.*\bpackage-lock\.json\b/u.test(line));
      const installed = lines.findIndex((line) => /\bnpm ci\b/u.test(line));
      assert.ok(copied >= 0 && copied < installed, `${app} [${stage.name}] lacks the lockfile`);
      for (const command of ciCommands(stage)) {
        assert.match(command, /--ignore-scripts\b/u, `${app} [${stage.name}] runs install scripts`);
        assert.match(command, /--include-workspace-root\b/u, `${app} [${stage.name}]`);
      }
    }
  }
});

test('every install selects its own workspace and exactly the shared packages the image builds', () => {
  for (const app of SERVICES) {
    const built = builtPackages(app);
    for (const name of sharedClosure(app)) {
      assert.ok(built.has(name), `${app} depends on ${name} but never builds it`);
    }
    const expected = [app, ...[...built].map((name) => `packages/${name}`)].sort();
    for (const stage of stages(app)) {
      for (const command of ciCommands(stage)) {
        assert.deepEqual(selectedWorkspaces(command), expected, `${app} [${stage.name}]`);
      }
    }
  }
});

test('every selected workspace has its manifest copied before npm ci', () => {
  for (const app of SERVICES) {
    for (const stage of stages(app).filter((entry) => ciCommands(entry).length > 0)) {
      const lines = inheritedLines(app, stage);
      const before = lines
        .slice(
          0,
          lines.findIndex((line) => /\bnpm ci\b/u.test(line)),
        )
        .join('\n');
      for (const workspace of selectedWorkspaces(ciCommands(stage)[0])) {
        const directory = workspace.startsWith('packages/') ? workspace : `apps/${workspace}`;
        const copiesTree = /^COPY packages\/ /mu.test(before) && directory.startsWith('packages/');
        assert.ok(
          copiesTree || before.includes(`${directory}/package.json`),
          `${app} [${stage.name}] installs ${directory} without its package.json`,
        );
      }
    }
  }
});

test('a backend image ships only production dependencies', () => {
  for (const app of BACKENDS) {
    const prod = stageNamed(app, 'prod-deps');
    assert.ok(prod, `${app} has no prod-deps stage`);
    assert.equal(ciCommands(prod).length, 1, app);
    assert.match(ciCommands(prod)[0], /--omit=dev\b/u, app);

    const runner = stageNamed(app, 'runner').lines.join('\n');
    assert.match(
      runner,
      /^COPY --from=prod-deps \/app\/node_modules \.\/node_modules$/mu,
      `${app} must take node_modules from the production-only install`,
    );
    assert.doesNotMatch(runner, /--from=(?:builder|deps) \/app\/node_modules/u, app);
    // A dependency npm could not hoist lives beside the workspace that declares
    // it. Copying only the root node_modules would silently lose it.
    assert.ok(
      runner.includes(`COPY --from=prod-deps /app/apps/${app}/node_modules ./dist/node_modules`),
      `${app} loses its nested production dependencies`,
    );
    assert.match(runner, /COPY --from=prod-deps \/app\/packages \/app\/packages/u, app);
  }
});

test('a build stage drops stale host output and development trees before the runner copies packages', () => {
  for (const app of BACKENDS) {
    const builder = stageNamed(app, 'builder').lines.join('\n');
    assert.match(
      builder,
      /rm -rf (?:\/app\/)?packages\/\*\/dist\b/u,
      `${app} may ship a host dist`,
    );
    assert.match(builder, /rm -rf (?:\/app\/)?packages\/\*\/node_modules\b/u, app);
  }
});

test('the build proves every import of the shipped code resolves in the shipped tree', () => {
  for (const app of BACKENDS) {
    const runner = runLines(stageNamed(app, 'runner')).join('\n');
    assert.match(
      runner,
      /source=tools\/docker\/verify-runtime-imports\.mjs,target=\S+\s+node \S+ \/app\/dist \/app\/packages/u,
      `${app} never verifies its runtime imports`,
    );
  }
});

test('a Prisma service image carries everything its start-up migration needs', () => {
  let checked = 0;
  for (const app of BACKENDS) {
    if (!existsSync(repoPath(`apps/${app}/prisma/contract.prisma`))) continue;
    checked += 1;
    const runner = stageNamed(app, 'runner').lines.join('\n');
    assert.match(
      runner,
      /^COPY tools\/prisma\/migrate-service\.mjs tools\/prisma\/orm-cli\.mjs \.\/tools\/prisma\/$/mu,
      `${app} cannot migrate at start`,
    );
    assert.match(runner, new RegExp(`apps/${app}/prisma \\./prisma$`, 'mu'), app);
    assert.match(
      runner,
      new RegExp(`apps/${app}/prisma\\.config\\.ts \\./prisma\\.config\\.ts$`, 'mu'),
      app,
    );
    // Prisma 8 has no engine to download, and `prisma` itself (about 650 MB) stays off the server.
    assert.doesNotMatch(stageNamed(app, 'prod-deps').lines.join('\n'), /@prisma\/engines/u, app);
    const manifest = JSON.parse(readFileSync(repoPath(`apps/${app}/package.json`), 'utf8'));
    assert.ok(manifest.dependencies['@prisma/orm-toolchain'], `${app} ships no migration command`);
    assert.equal(manifest.dependencies.prisma, undefined, `${app} ships the whole Prisma CLI`);
  }
  assert.ok(checked >= 19, `expected at least 19 Prisma services, checked ${checked}`);
});

test('no production image ships npm, and no production entrypoint calls it', () => {
  for (const app of SERVICES) {
    const final = stages(app).at(-1);
    const runner = runLines({ lines: inheritedLines(app, final) }).join('\n');
    assert.match(runner, /apt-get upgrade -y --no-install-recommends/u, `${app} skips OS updates`);
    assert.match(
      runner,
      /rm -rf [^\n]*\/usr\/local\/lib\/node_modules\/npm [^\n]*\/usr\/local\/bin\/npm [^\n]*\/usr\/local\/bin\/npx/u,
      `${app} ships npm and the libraries bundled inside it`,
    );
  }
  const entrypoints = [
    'scripts/docker-entrypoint.prod.sh',
    ...BACKENDS.map((app) => `apps/${app}/docker-entrypoint.prod.sh`).filter((file) =>
      existsSync(repoPath(file)),
    ),
  ];
  for (const file of entrypoints) {
    const commands = read(file)
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    assert.doesNotMatch(commands, /\b(?:npm|npx)\s/u, `${file} needs npm, which no image ships`);
  }
});

test('every image defaults to a non-root user (CI config scan, DS-0002)', () => {
  for (const app of SERVICES) {
    const users = stages(app)
      .at(-1)
      .lines.filter((line) => line.startsWith('USER '));
    assert.ok(users.length > 0, `${app} runs as root unless told otherwise`);
    assert.doesNotMatch(users.at(-1), /^USER (?:root|0)\b/u, app);
  }
});

test('only the two volume-repair entrypoints are started as root, and they drop it', () => {
  const compose = read('docker/docker-compose.prod.services.yml');
  const rootServices = [];
  let current = '';
  for (const line of compose.split('\n')) {
    current = /^ {2}([a-z0-9-]+):\s*$/u.exec(line)?.[1] ?? current;
    if (/^ {4}user:\s*['"]?(?:0|root)\b/u.test(line)) rootServices.push(current);
  }
  assert.deepEqual(rootServices.sort(), ['file-service', 'llamacpp-service']);
  for (const service of rootServices) {
    const script = read(`apps/claw-${service}/docker-entrypoint.prod.sh`);
    assert.match(script, /if \[ "\$\(id -u\)" = "0" \]; then/u, service);
    assert.match(script, /exec runuser -u nestjs -- \/app\/docker-entrypoint\.prod\.sh/u, service);
    // Without root there is nothing to repair: say why instead of failing on the first write.
    assert.match(script, /\[ ! -w "\$[A-Z_]+_PATH" \]/u, service);
  }
});

test('the lockfile records the compiler binary the images build with', () => {
  const compiler = lock.packages['node_modules/typescript7'].version;
  assert.equal(lock.packages['node_modules/@typescript/typescript-linux-x64']?.version, compiler);
});

test('every workspace manifest declares what the lockfile pins for it', () => {
  const external = (section = {}) =>
    Object.fromEntries(
      Object.entries(section)
        .filter(([name]) => !name.startsWith('@claw/'))
        .sort(([a], [b]) => a.localeCompare(b)),
    );
  const directories = [
    '',
    ...SERVICES.map((app) => `apps/${app}`),
    ...readdirSync(repoPath('packages')).map((name) => `packages/${name}`),
  ];
  for (const directory of directories) {
    const manifest = json(directory ? `${directory}/package.json` : 'package.json');
    const locked = lock.packages[directory];
    assert.ok(locked, `${directory || 'the root'} is missing from package-lock.json`);
    for (const section of ['dependencies', 'devDependencies', 'optionalDependencies']) {
      assert.deepEqual(
        external(manifest[section]),
        external(locked[section]),
        `${directory || 'root'} ${section} differ from package-lock.json; every image build fails`,
      );
    }
  }
});

test('the CI image scan outlives the largest image and still fails on a finding', () => {
  const workflow = read('.github/workflows/ci.yml');
  const job = workflow.slice(workflow.indexOf('\n  image-scan:'));
  const scan = job.slice(
    job.indexOf('- name: Scan the image for vulnerabilities'),
    job.indexOf('\n  submodule-integrity:'),
  );
  // research-service ships Chromium; on 2026-12-01 its scan stopped at Trivy's 5 minute default.
  assert.match(scan, /^\s+timeout: 20m$/mu);
  assert.match(scan, /^\s+exit-code: '1'$/mu);
  assert.match(scan, /^\s+severity: HIGH,CRITICAL$/mu);
  assert.doesNotMatch(
    job.slice(0, job.indexOf('\n  submodule-integrity:')),
    /trivyignores|ignore-policy|skip-files|skip-dirs|continue-on-error/u,
  );
});

test('the build context never carries an environment file from any directory', () => {
  const ignored = read('.dockerignore').split('\n');
  assert.ok(ignored.includes('**/.env'), '.env alone only matches the context root');
  assert.ok(ignored.includes('**/.env.*'));
});
