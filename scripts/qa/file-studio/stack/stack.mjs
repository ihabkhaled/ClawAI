// Starts, reloads and removes the file studio test stack (README.md).
//   node stack.mjs up | seed | reload <service...|changed|all> | queue <script> | status | users | logs <service> [lines] | plans [n] | stop
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

import { changedSince } from './sources.mjs';
import {
  bearer,
  call,
  ENV_FILE,
  fail,
  print,
  readArgs,
  readEnv,
  readUsers,
  ROOT,
  sleep,
  STACK_DIR,
  STATE_DIR,
  URLS,
  USERS_FILE,
  writeUsers,
} from './lib.mjs';

const SERVICES = [
  'convert-worker',
  'auth-service',
  'routing-service',
  'chat-service',
  'file-service',
  'file-generation-service',
];
const PLAIN = ['postgres', 'redis', 'rabbitmq', 'clamav', 'fake'];
const PLANS = [
  'free',
  'free',
  'free',
  'starter',
  'starter',
  'plus',
  'plus',
  'pro',
  'pro',
  'team',
  'scale',
  'unlimited',
];
const ACCOUNTS_FILE = path.join(STATE_DIR, 'accounts.json');
const QUEUE_FILE = path.join(STATE_DIR, 'queue');
// stack.compose.yml reads it for the images it runs; `docker build` passes it on below.
process.env.NODE_VERSION = readFileSync(path.join(ROOT, '.nvmrc'), 'utf8').trim();
const LOCK_BEAT_MS = 5000;
const LOCK_DEAD_MS = 60_000;
const HEALTH_WAIT_MS = 300_000;

const image = (service) => `fstudio/${service}:stack`;
/** The copy that ran before the last reload. It needs a name: Docker drops an image that has none. */
const previousImage = (service) => `fstudio/${service}:previous`;
const docker = (args, options = {}) =>
  execFileSync('docker', args, {
    encoding: 'utf8',
    maxBuffer: 2 ** 26,
    windowsHide: true,
    ...options,
  });
const quiet = (args) => spawnSync('docker', args, { encoding: 'utf8', windowsHide: true });
const compose = (...args) =>
  docker(
    ['compose', '--env-file', ENV_FILE, '-f', path.join(STACK_DIR, 'stack.compose.yml'), ...args],
    { stdio: 'inherit', cwd: STACK_DIR },
  );
const say = (text) => process.stdout.write(`${text}\n`);

function ensureEnv() {
  if (existsSync(ENV_FILE)) return;
  mkdirSync(STATE_DIR, { recursive: true });
  const secret = (bytes) => randomBytes(bytes).toString('hex');
  writeFileSync(
    ENV_FILE,
    [
      `FSTUDIO_JWT_SECRET=${secret(32)}`,
      `FSTUDIO_SERVICE_TOKEN=${secret(32)}`,
      `FSTUDIO_ENCRYPTION_KEY=${secret(32)}`,
      `FSTUDIO_PASSWORD=Fs-${secret(8)}-Aa1`,
      '',
    ].join('\n'),
    { mode: 0o600 },
  );
}

const imageId = (service) =>
  quiet(['image', 'inspect', '--format', '{{.Id}}', image(service)]).stdout.trim();

/**
 * One reload of a service at a time: two builds of the same tag, or two recreations, would undo each other. The holder
 * touches its lock while it works, so a lock left by a killed run is taken over after a minute.
 */
async function withLock(service, work) {
  const lock = path.join(STATE_DIR, `reload-${service}.lock`);
  mkdirSync(STATE_DIR, { recursive: true });
  for (let waited = false; ; waited = true) {
    try {
      mkdirSync(lock);
      break;
    } catch {
      const age = Date.now() - (statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
      if (age > LOCK_DEAD_MS) rmSync(lock, { recursive: true, force: true });
      if (!waited) say(`Somebody else is reloading ${service}, waiting for it.`);
      await sleep(2000);
    }
  }
  const beat = setInterval(() => utimesSync(lock, new Date(), new Date()), LOCK_BEAT_MS);
  try {
    return await work();
  } finally {
    clearInterval(beat);
    rmSync(lock, { recursive: true, force: true });
  }
}

/** When the source of the running image was read. Not the image's own date: a fully cached build keeps the old one. */
const builtFile = (service) => path.join(STATE_DIR, `built-${service}`);
function builtAt(service) {
  if (existsSync(builtFile(service))) return Number(readFileSync(builtFile(service), 'utf8'));
  return (
    Date.parse(
      quiet(['image', 'inspect', '--format', '{{.Created}}', image(service)]).stdout.trim(),
    ) || 0
  );
}

/** One docker command, behind the queue this PC uses for heavy work when one was set. The output is kept, not shown. */
const heavily = (args) =>
  new Promise((resolve) => {
    const queue = existsSync(QUEUE_FILE) ? readFileSync(QUEUE_FILE, 'utf8').trim() : '';
    const [command, ...rest] =
      queue === '' ? ['docker', ...args] : ['sh', queue, 'docker', ...args];
    const child = spawn(command, rest, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let beganAt = Date.now();
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding('utf8').on('data', (text) => {
        if (output === '') beganAt = Date.now(); // the first word from docker: the queue is behind us
        output += text;
      });
    child.on('error', (error) =>
      resolve({ status: 1, output: `${output}ERROR: ${error.message}\n` }),
    );
    child.on('close', (status) => resolve({ status, output, beganAt }));
  });

/**
 * The service's own Dockerfile, except that a type error does not end the build: the compiler writes its output
 * anyway, and this finishes it as the build does. For a tree where somebody else's file is half-written.
 */
function looseDockerfile(service, strict) {
  const step = /^RUN npm run build$/mu;
  const text = readFileSync(strict, 'utf8');
  if (!step.test(text))
    return fail(`${strict} has no "RUN npm run build" step, so --loose cannot work`);
  const finish =
    "import('/app/tools/typescript/finish-build.mjs').then((m) => process.exit(m.finishBuild({ project: 'tsconfig.build.json' })))";
  const loose = path.join(STATE_DIR, `Dockerfile.${service}`);
  writeFileSync(
    loose,
    text.replace(step, () => `RUN npm run build || node -e "${finish}"`),
  );
  return loose;
}

/** The production image of the current source. A failed build leaves the running service and its image alone. */
async function build(service, isLoose = false) {
  const log = path.join(STATE_DIR, `build-${service}.log`);
  const dockerfile = path.join(ROOT, 'apps', `claw-${service}`, 'Dockerfile');
  const startedAt = Date.now();
  const {
    status: exit,
    output,
    beganAt,
  } = await heavily([
    'build',
    '--progress=plain',
    '--build-arg',
    'NODE_VERSION',
    '-f',
    isLoose ? looseDockerfile(service, dockerfile) : dockerfile,
    '-t',
    image(service),
    ROOT,
  ]);
  writeFileSync(log, output);
  const lines = [
    ...new Set(
      output
        .split('\n')
        .map((line) => line.replace(/^(?:#\d+ )?[\d.]+ /u, ''))
        .filter((line) => /error TS|^ERROR/u.test(line)),
    ),
  ];
  if (exit !== 0) {
    say(`BUILD FAILED ${service}; the running copy was left as it is. Full log: ${log}`);
    say(lines.slice(0, 12).join('\n'));
    return false;
  }
  writeFileSync(builtFile(service), String(beganAt));
  say(
    `built ${service} in ${String(Math.round((Date.now() - startedAt) / 1000))} s, waiting included`,
  );
  if (lines.length > 0)
    say(
      `  with ${String(lines.length)} TYPE ERROR(S), so its result proves nothing about these files:\n${lines.slice(0, 12).join('\n')}`,
    );
  return true;
}

const healthOf = (service) =>
  quiet([
    'inspect',
    '--format',
    '{{.State.Status}}/{{if .State.Health}}{{.State.Health.Status}}{{end}}',
    `fstudio-${service}`,
  ]).stdout.trim() || 'absent';

/** A container that keeps ending is not going to become healthy. */
const isCrashing = (service) =>
  Number(
    quiet(['inspect', '--format', '{{.RestartCount}}', `fstudio-${service}`]).stdout.trim() || 0,
  ) >= 3;

async function waitHealthy(services) {
  const until = Date.now() + HEALTH_WAIT_MS;
  let waiting = services;
  while (waiting.length > 0 && Date.now() < until && !waiting.some(isCrashing)) {
    waiting = waiting.filter((service) => healthOf(service) !== 'running/healthy');
    if (waiting.length > 0) await sleep(1500);
  }
  for (const service of waiting) {
    say(`NOT HEALTHY ${service} (${healthOf(service)}). Last lines:`);
    say(logsOf(service, 25));
  }
  return waiting.length === 0;
}

function logsOf(service, lines) {
  const { stdout, stderr } = quiet(['logs', '--tail', String(lines), `fstudio-${service}`]);
  return `${stdout ?? ''}${stderr ?? ''}`;
}

async function up(args) {
  ensureEnv();
  const wanted =
    args.build === true ? SERVICES : SERVICES.filter((service) => imageId(service) === '');
  for (const service of wanted) {
    if (!(await withLock(service, () => build(service))))
      fail('Fix the build above and run up again.');
  }
  compose('up', '-d', '--remove-orphans');
  if (!(await waitHealthy([...PLAIN, ...SERVICES]))) fail('The stack is not whole.');
  await seed();
  status();
}

/**
 * Loads the new image's whole module graph before it replaces the running copy: a name one file imports and another
 * no longer exports is a type error to the compiler and a crash at start. '' is fine; a missing setting is not a
 * problem of the code. The worker has no module to load without starting it.
 */
function loadProblem(service) {
  const entry = '/app/dist/app/app.module.js';
  const script = `import('${entry}').then(() => process.exit(0), (e) => { if (e instanceof SyntaxError || e.code === 'ERR_MODULE_NOT_FOUND') { console.log(e.message); process.exit(3); } process.exit(0); })`;
  if (service === 'convert-worker') return '';
  const { status, stdout } = quiet([
    'run',
    '--rm',
    '--network',
    'none',
    '--memory',
    '512m',
    '--entrypoint',
    'node',
    image(service),
    '-e',
    script,
  ]);
  return status === 3 ? stdout.trim() : '';
}

/** Gives the copy that ran before its name back. */
function putBack(service, ranSince) {
  docker(['tag', previousImage(service), image(service)]);
  writeFileSync(builtFile(service), String(ranSince));
}

/** Builds one service and puts it in place of the running copy; the data stays. */
async function swap(service, isLoose) {
  if (service === 'fake') {
    docker(['restart', 'fstudio-fake']);
    return waitHealthy(['fake']);
  }
  const before = imageId(service);
  const ranSince = builtAt(service);
  if (before !== '') docker(['tag', before, previousImage(service)]);
  if (!(await build(service, isLoose))) return false;
  const problem = loadProblem(service);
  if (problem !== '') {
    putBack(service, ranSince);
    say(
      `${service} built, but its code cannot be loaded; the running copy was left as it is.\n${problem}`,
    );
    return false;
  }
  compose('up', '-d', '--no-deps', service);
  const made = imageId(service);
  if (await waitHealthy([service])) return true;
  if (before === '' || before === made) return false;
  // The other testers need a stack that works: the copy that ran before comes back.
  putBack(service, ranSince);
  compose('up', '-d', '--no-deps', service);
  say(
    `${service} did not start; the copy that ran before is back: ${(await waitHealthy([service])) ? 'healthy' : 'NOT healthy'}`,
  );
  return false;
}

/** The script heavy builds wait behind, as in `sh <script> docker build`. Kept for every tester of this stack. */
function setQueue(script) {
  mkdirSync(STATE_DIR, { recursive: true });
  if (script === undefined || script === 'none') rmSync(QUEUE_FILE, { force: true });
  else if (existsSync(script)) writeFileSync(QUEUE_FILE, script);
  else fail(`No such file: ${script}`);
  say(
    existsSync(QUEUE_FILE)
      ? `builds wait behind ${readFileSync(QUEUE_FILE, 'utf8')}`
      : 'builds start at once',
  );
}

async function reload(names, isLoose) {
  if (names.length === 0) fail(`reload what? ${SERVICES.join(' ')} fake, or changed, or all`);
  let services = names;
  if (names.includes('all')) services = [...SERVICES, 'fake'];
  else if (names.includes('changed'))
    services = SERVICES.filter(
      (service) => changedSince(ROOT, service, builtAt(service)).length > 0,
    );
  if (services.length === 0) {
    say('Every service already runs the code in this tree.');
    return;
  }
  const unknown = services.filter((name) => ![...SERVICES, 'fake'].includes(name));
  if (unknown.length > 0) fail(`Not a service of this stack: ${unknown.join(' ')}`);
  readEnv();
  const failed = [];
  for (const service of services)
    if (!(await withLock(service, () => swap(service, isLoose)))) failed.push(service);
  if (services.includes('routing-service') || services.includes('auth-service')) await seed();
  const fresh = services.filter((service) => !failed.includes(service));
  if (fresh.length > 0) say(`reloaded ${fresh.join(' ')}`);
  if (failed.length > 0) fail(`NOT reloaded: ${failed.join(' ')}, see above.`);
}

const signIn = async (email, password) =>
  (await call(`${URLS.auth}/auth/login`, { method: 'POST', body: { email, password } })).tokens
    .accessToken;

/** The password auth-service gives a new account has to be changed before the account may do anything. */
const firstPassword = () => `First-${readEnv().FSTUDIO_PASSWORD}`;

const readyAccounts = () =>
  existsSync(ACCOUNTS_FILE) ? JSON.parse(readFileSync(ACCOUNTS_FILE, 'utf8')) : [];

/**
 * A token. A new account gets its lasting password first. Which accounts have theirs is written down, not tried
 * out: a few failed sign-ins switch on auth-service's bot check, for every tester.
 */
async function login(email) {
  const password = readEnv().FSTUDIO_PASSWORD;
  const ready = readyAccounts();
  if (!ready.includes(email)) {
    const token = await signIn(email, firstPassword());
    await call(`${URLS.auth}/users/me/password`, {
      method: 'PATCH',
      headers: bearer({ token }),
      body: { currentPassword: firstPassword(), newPassword: password },
    });
    writeFileSync(ACCOUNTS_FILE, JSON.stringify([...ready, email]));
  }
  return signIn(email, password);
}

/** The token of an earlier seed while auth-service still takes it: sign-ins are limited, and testers share them. */
async function keptToken(email) {
  const known = existsSync(USERS_FILE)
    ? readUsers().find((user) => user.email === email)
    : undefined;
  if (known === undefined) return null;
  return call(`${URLS.auth}/auth/me`, { headers: bearer(known) }).then(
    () => known.token,
    () => null,
  );
}

/** Users through the admin's own routes, so the plan rules a tester meets are the real ones. Safe to repeat. */
async function seed() {
  const admin = {
    n: 0,
    email: 'admin@fstudio.test',
    plan: 'admin',
    token: (await keptToken('admin@fstudio.test')) ?? (await login('admin@fstudio.test')),
  };
  const headers = bearer(admin);
  const listed = await call(`${URLS.auth}/admin/plans`, { headers });
  const plans = Array.isArray(listed) ? listed : (listed.data ?? listed.plans ?? []);
  const found = await call(`${URLS.auth}/users?limit=100`, { headers });
  const existing = new Set((found.data ?? found.users ?? []).map(({ email }) => email));
  const users = [];
  for (const [index, slug] of PLANS.entries()) {
    const n = index + 1;
    const email = `user${String(n).padStart(2, '0')}@fstudio.test`;
    const plan =
      plans.find((one) => one.slug === slug) ?? fail(`No plan "${slug}" in auth-service`);
    if (!existing.has(email)) {
      const made = await call(`${URLS.auth}/users`, {
        method: 'POST',
        headers,
        body: {
          email,
          username: `fsuser${String(n).padStart(2, '0')}`,
          password: firstPassword(),
          role: 'USER',
        },
      });
      await call(`${URLS.auth}/admin/plans/users/${made.id}/assign`, {
        method: 'POST',
        headers,
        body: {
          planId: plan.id,
          ...(plan.isTrial === true ? { durationDays: 3650 } : { durationMonths: 12 }),
          grantReason: 'File studio test user',
        },
      });
    }
    const token = (await keptToken(email)) ?? (await login(email));
    const { sub } = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    users.push({ n, email, plan: slug, id: sub, token });
  }
  writeUsers([...users, admin]);
  // The router chain ships disabled and unresolved; an admin runs these two on a new install.
  const chain = await call(`${URLS.routing}/routing/models/discovery/run`, {
    method: 'POST',
    headers,
  });
  await call(`${URLS.routing}/routing/configurations/enable`, { method: 'POST', headers });
  say(
    `${String(users.length)} users ready; router chain on, ${String(chain.aliases?.unresolved?.length ?? '?')} unresolved entries`,
  );
}

function status() {
  for (const service of PLAIN) say(`${service.padEnd(26)}${healthOf(service)}`);
  for (const service of SERVICES) {
    const at = builtAt(service);
    const newer = changedSince(ROOT, service, at);
    const age =
      newer.length === 0
        ? 'runs the current code'
        : `OLD CODE: ${String(newer.length)} newer file(s), last ${newer[0].file}`;
    say(
      `${service.padEnd(26)}${healthOf(service).padEnd(18)}built ${new Date(at).toISOString().slice(0, 19)}Z  ${age}`,
    );
  }
  say(
    quiet([
      'stats',
      '--no-stream',
      '--format',
      'table {{.Name}}\t{{.MemUsage}}\t{{.CPUPerc}}',
      ...[...PLAIN, ...SERVICES].map((name) => `fstudio-${name}`),
    ]).stdout.trim(),
  );
}

/** Removes everything this stack made, and nothing else. */
function stop() {
  compose('down', '--volumes', '--remove-orphans', '--timeout', '15');
  for (const service of SERVICES) quiet(['image', 'rm', image(service), previousImage(service)]);
  rmSync(STATE_DIR, { recursive: true, force: true });
  say('removed');
}

// `status | head` closes the pipe early; that is not a failure.
process.stdout.on('error', (error) => process.exit(error.code === 'EPIPE' ? 0 : 1));

const args = readArgs(process.argv.slice(2));
const [command, ...rest] = args._;
switch (command) {
  case 'up':
    await up(args);
    break;
  case 'seed':
    await seed();
    break;
  case 'reload':
    await reload(rest, args.loose === true);
    break;
  case 'queue':
    setQueue(rest[0]);
    break;
  case 'status':
    status();
    break;
  case 'logs':
    say(logsOf(rest[0] ?? fail('logs of which service?'), Number(rest[1] ?? 100)));
    break;
  case 'users':
    print(
      existsSync(USERS_FILE)
        ? readUsers().map(({ n, email, plan, id }) => ({ n, email, plan, id }))
        : [],
    );
    break;
  case 'plans':
    print(
      (await call(`${URLS.fake}/__fake/log?lane=planner&last=${String(rest[0] ?? 10)}`)).map(
        ({ at, by, message, handles, answer }) => ({ at, by, message, handles, answer }),
      ),
    );
    break;
  case 'stop':
    stop();
    break;
  default:
    fail(
      'stack.mjs up [--build] | seed | users | reload <service...|fake|changed|all> [--loose] | queue <script|none> | status | logs <service> [lines] | plans [n] | stop',
    );
}
