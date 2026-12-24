// Settings of one runner invocation. Everything that can widen what the agent may do is fixed HERE and never read
// from the fix request: a report can never add a file, a command or money.
import { resolve } from 'node:path';

export const WRITE_SCOPE = ['src/**', 'tests/**'];

// Protected change classes (ADR-229, invariant 1) stay closed even inside the scope, as a file or a folder name.
const PROTECTED_WORDS = [
  'auth',
  'credential',
  'secret',
  'token',
  'permission',
  'policy',
  'approval',
  'redaction',
  'sandbox',
  'telemetry',
  'incident',
  'billing',
  'update',
];
export const WRITE_DENY = [
  '**/package.json',
  '**/package-lock.json',
  '**/*.lock',
  '**/*-lock.*',
  '**/*hook*/**',
  '**/*.env*',
  ...PROTECTED_WORDS.flatMap((word) => [`**/*${word}*`, `**/*${word}*/**`]),
];

export const ALLOWED_TOOLS = 'read,write,command';
// The folder the coding agent's own test settings pick up, and the only one the checks run.
export const TEST_FOLDER = 'tests/unit/healing';
// Called through `node`: the image has no npm, whose own libraries fail the image scan (ADR-246).
export const DONE_CHECKS = [
  ['node', 'node_modules/typescript/bin/tsc', '--noEmit'],
  ['node', 'node_modules/vitest/vitest.mjs', 'run', TEST_FOLDER, '--maxWorkers=1'],
];
export const IMAGE = 'claw-healing:local';
// invariant(cost): the model-turn budget of one repair attempt
export const MAX_TURNS = '60';
// invariant(protocol): everything in the containers ends this long before the claim runs out
export const LEASE_MARGIN_SECONDS = 120;
// invariant(protocol): how often the runner asks whether an admin stopped the request
export const STOP_CHECK_MS = 10_000;

export class UsageError extends Error {}

function flags(argv) {
  const found = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const [name, value] = [argv[index], argv[index + 1]];
    if (!['--max-usd', '--model', '--provider', '--runner-id'].includes(name)) {
      throw new UsageError(`unknown option: ${String(name)}`);
    }
    if (value === undefined || value.startsWith('--'))
      throw new UsageError(`${name} needs a value`);
    found.set(name, value);
  }
  return found;
}

/** An https origin, or plain http to this computer only. */
function originOf(value, name) {
  const url = URL.canParse(value ?? '') ? new URL(value) : null;
  const local = url !== null && ['localhost', '127.0.0.1'].includes(url.hostname);
  if (url === null || (url.protocol !== 'https:' && !local)) {
    throw new UsageError(`${name} must be an https URL, or http to this computer`);
  }
  return url.origin;
}

/** The ClawAI credential. It stays in the runner: the container never receives it. */
function authFrom(env) {
  if (env.CLAW_TOKEN) return { token: env.CLAW_TOKEN };
  if (env.CLAW_EMAIL && env.CLAW_PASSWORD) {
    return { email: env.CLAW_EMAIL, password: env.CLAW_PASSWORD };
  }
  throw new UsageError('no credential: set CLAW_TOKEN, or CLAW_EMAIL and CLAW_PASSWORD');
}

export function readConfig(argv, env, root) {
  const found = flags(argv);
  const maxUsd = found.get('--max-usd');
  // Required, no default: a run that could spend without a stated limit does not start.
  if (maxUsd === undefined || !/^\d+(?:\.\d{1,2})?$/.test(maxUsd) || Number(maxUsd) <= 0) {
    throw new UsageError('--max-usd <dollars> is required and must be above 0, such as 1.50');
  }
  if (found.get('--model') === undefined) throw new UsageError('--model <id> is required');
  const token = env.INCIDENT_HEAL_TOKEN ?? '';
  if (token.length < 32) throw new UsageError('INCIDENT_HEAL_TOKEN is missing or too short');
  return {
    token,
    maxUsd,
    model: found.get('--model'),
    provider: found.get('--provider'),
    runnerId: found.get('--runner-id') ?? 'lead-runner',
    serviceUrl: originOf(env.HEAL_SERVICE_URL, 'HEAL_SERVICE_URL'),
    backendOrigin: originOf(env.CLAW_BACKEND_URL ?? 'https://claw-ai.co', 'CLAW_BACKEND_URL'),
    auth: authFrom(env),
    workspace: resolve(root, 'apps', 'claw-coding-agent'),
    stateDir: resolve(root, '.clawai-lab', 'healing'),
    // Never read from the command line or the environment: nothing can point a run somewhere else.
    image: IMAGE,
    agent: ['node', '/opt/agent/dist/headless.mjs'],
    checks: DONE_CHECKS,
  };
}
