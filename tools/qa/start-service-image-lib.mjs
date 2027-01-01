// Pure parts of the service image start check (tools/qa/start-service-image.mjs).
// Everything about one service is read from the repository's own files, never hard-coded.
import { load } from 'js-yaml';

const DATABASE_KEY = /_(DATABASE_URL|MONGODB_URI)$/;
const SERVICE_URL_KEY = /_SERVICE_URL$/;
const HEX_KEY = /ENCRYPTION_KEY$/;
const SECRET_KEY = /(SECRET|TOKEN|PASSWORD|_KEY|PEPPER)$/;
const ALWAYS_SET = ['JWT_SECRET', 'ENCRYPTION_KEY', 'INTER_SERVICE_AUTH_TOKEN'];
const URL_KEYS = ['REDIS_URL', 'RABBITMQ_URL'];
// What the root .env gives every service for TLS; the files come from the mounted certs folder.
const TLS_ENV = {
  HTTPS_CERT_PATH: '/certs/claw.crt',
  HTTPS_KEY_PATH: '/certs/claw.key',
  NODE_EXTRA_CA_CERTS: '/certs/rootCA.pem',
};
const ERROR_LINE =
  /error|exception|can't resolve|cannot|failed|missing|required|invalid|denied|fatal/i;
const INTERPOLATION = /\$\{([A-Z0-9_]+)(?::?-([^}]*))?[^}]*\}/g;

export function normalizeServiceName(name) {
  const bare = name.replace(/^claw-/, '');
  if (!/^[a-z][a-z0-9-]*$/.test(bare)) throw new Error(`not a service name: ${name}`);
  return bare;
}

const mountsCerts = (entry) =>
  (entry.volumes ?? []).some((volume) => String(volume).includes(':/certs'));

/** Image, build file and health command of one service, from the production compose files. */
export function readComposeService(servicesYaml, databasesYaml, service) {
  const services = load(servicesYaml).services;
  const entry = services[service] ?? services[`${service}-service`];
  if (!entry?.build?.dockerfile) throw new Error(`no buildable compose service for "${service}"`);
  const test = entry.healthcheck?.test;
  if (!Array.isArray(test)) throw new Error(`service "${service}" has no compose health check`);
  const infra = load(databasesYaml).services;
  const imageOf = (pick) => Object.values(infra).find((item) => pick(item.image ?? ''))?.image;
  return {
    dockerfile: entry.build.dockerfile,
    health: test[0] === 'CMD-SHELL' ? ['sh', '-c', test[1]] : test.slice(1),
    environment: {
      ...(mountsCerts(entry) ? TLS_ENV : {}),
      ...literalEnvironment(entry.environment),
    },
    mountsCerts: mountsCerts(entry),
    images: {
      postgres: imageOf((image) => /postgres|pgvector/.test(image)),
      redis: imageOf((image) => image.startsWith('redis:')),
      rabbitmq: imageOf((image) => image.startsWith('rabbitmq:')),
      mongo: imageOf((image) => image.startsWith('mongo:')),
    },
  };
}

/** Compose `environment:` values with `${VAR:-default}` resolved to the default; no .env is read. */
export function literalEnvironment(environment = {}) {
  const pairs = Array.isArray(environment)
    ? environment.map((line) => String(line).split(/=(.*)/s))
    : Object.entries(environment);
  const resolved = pairs.map(([key, value]) => [
    key,
    String(value ?? '').replace(INTERPOLATION, (_match, _name, fallback) => fallback ?? ''),
  ]);
  return Object.fromEntries(resolved.filter(([, value]) => value !== ''));
}

/** Keys of a zod env schema that have neither a default nor `.optional()`. */
export function requiredEnvKeys(source) {
  const declarations = source.split(/^ {2}(?=[A-Z][A-Z0-9_]*:)/m).slice(1);
  return declarations
    .map((declaration) => declaration.split(/\n(?=\S|\s*\})/)[0])
    .filter((declaration) => !/\.(optional|default|nullish)\(/.test(declaration))
    .map((declaration) => declaration.slice(0, declaration.indexOf(':')));
}

export function databaseKeys(source) {
  const found = source.match(/\b[A-Z][A-Z0-9_]*_(?:DATABASE_URL|MONGODB_URI)\b/g) ?? [];
  // A shadow or test database is a developer's tool: given the real one, a migration command fails.
  return [...new Set(found)].filter((key) => !/_(SHADOW|TEST)_/.test(key));
}

export function needsMongo(keys) {
  return keys.some((key) => key.endsWith('_MONGODB_URI'));
}

function valueFor(key, { hosts, password, random }) {
  if (key.endsWith('_MONGODB_URI')) {
    return `mongodb://claw:${password}@${hosts.mongo}:27017/startcheck?authSource=admin`;
  }
  if (DATABASE_KEY.test(key))
    return `postgresql://claw:${password}@${hosts.postgres}:5432/startcheck`;
  if (key === 'REDIS_URL') return `redis://${hosts.redis}:6379`;
  if (key === 'RABBITMQ_URL') return `amqp://claw:${password}@${hosts.rabbitmq}:5672`;
  if (SERVICE_URL_KEY.test(key)) return 'https://not-running.invalid:9';
  if (HEX_KEY.test(key)) return random(32);
  if (SECRET_KEY.test(key)) return random(20);
  return undefined;
}

/**
 * The environment of the service container: compose literals, then throwaway values.
 * `unknown` lists required keys this check cannot invent (pass them with --env).
 */
export function buildEnvironment({
  required,
  databases,
  literals,
  hosts,
  password,
  random,
  overrides,
}) {
  const env = { ...literals, NODE_ENV: 'production' };
  const unknown = [];
  for (const key of new Set([...required, ...databases, ...ALWAYS_SET, ...URL_KEYS])) {
    const value = valueFor(key, { hosts, password, random });
    if (value !== undefined) env[key] = value;
    else if (env[key] === undefined) unknown.push(key);
  }
  return { env: { ...env, ...overrides }, unknown: unknown.filter((key) => !(key in overrides)) };
}

export function redact(text, secrets) {
  return secrets.reduce((out, secret) => out.split(secret).join('<redacted>'), text);
}

/** The lines that explain a failed start; the tail of the log when none looks like an error. */
export function startErrorLines(log, limit = 30) {
  const lines = log.split('\n').filter((line) => line.trim() !== '');
  const errors = lines.filter((line) => ERROR_LINE.test(line));
  return (errors.length > 0 ? errors : lines).slice(-limit).map((line) => line.slice(0, 600));
}

export function parseArgs(argv) {
  const options = { overrides: {}, timeoutSeconds: 180, skipBuild: false };
  const rest = [...argv];
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === '--skip-build') options.skipBuild = true;
    else if (arg === '--context') options.context = rest.shift();
    else if (arg === '--timeout') options.timeoutSeconds = Number(rest.shift());
    else if (arg === '--env') {
      const [key, value] = String(rest.shift()).split(/=(.*)/s);
      options.overrides[key] = value ?? '';
    } else if (!arg.startsWith('-') && !options.service)
      options.service = normalizeServiceName(arg);
    else throw new Error(`unknown argument: ${arg}`);
  }
  if (!options.service) throw new Error('name one service');
  if (!(options.timeoutSeconds > 0)) throw new Error('--timeout needs a number of seconds');
  return options;
}
