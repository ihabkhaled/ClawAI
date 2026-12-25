// The runner's side of the container's only way out. The container holds no credential: it is added here, and
// only to the routes a coding run needs, with the model fixed and the number of model calls limited.

// invariant(security): the most one request line from the container may hold
export const REQUEST_MAX_BYTES = 8_000_000;
const ID = '[A-Za-z0-9_-]{1,80}';
// An ALLOW list: an account can do far more than a repair needs (files, other chats, media, workspace actions).
const ROUTES = [
  ['GET', '/auth/me(?:/entitlements|/usage(?:/breakdown)?)?'],
  ['GET', '/agent/runtime/protocol'],
  ['GET', '/agent/organizations/policy/effective'],
  ['GET', '/connectors/available-models'],
  ['GET', '/routing/models'],
  ['GET', '/chat-messages/model-access'],
  ['GET', '/credit/me'],
  ['POST', '/chat-threads'],
  ['GET', `/chat-threads/${ID}`],
  ['PATCH', `/chat-threads/${ID}`],
  ['GET', `/chat-messages/stream/${ID}`],
  ['POST', `/chat-messages/stream/${ID}/cancel`],
  ['GET', `/chat-messages/runtime/runs/${ID}/${ID}`],
  ['POST', '/chat-messages/runtime/runs'],
  ['POST', `/chat-messages/runtime/runs/${ID}/${ID}`],
].map(([method, path]) => ({ method, path: new RegExp(`^/api/v1${path}$`, 'u') }));

// invariant(security): a hostile program can ask for ever; the report names only the first refusals
const REFUSED_MAX = 100;

// What comes from the container may be any JSON: an object here must never throw.
const textOf = (value) => (typeof value === 'string' ? value : '?');

const PASSED_HEADERS = [
  'content-type',
  'accept',
  'last-event-id',
  'idempotency-key',
  'x-request-id',
];
const START = '/api/v1/chat-messages/runtime/runs';
// Every command of a run but `cancel` can make the server call the model again.
const COMMANDS = /^\/api\/v1\/chat-messages\/runtime\/runs\/[^/]+\/(?!cancel$)[^/]+$/u;
const MODEL_KEYS = ['model', 'preferredModel'];

function jsonOf(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** The path as it will be requested, or null when it is not exactly what was written. */
function cleanUrl(path, base) {
  if (typeof path !== 'string' || !path.startsWith('/') || /[\\\s#]|%2e|%2f|%5c/iu.test(path)) {
    return null;
  }
  const url = new URL(path, base);
  return url.origin === base && url.pathname === path.split('?')[0] ? url : null;
}

/** Why a request is refused, or null. `state.modelCalls` counts what was let through. */
export function refusalOf(request, config, state) {
  const url = cleanUrl(request.path, config.backendOrigin);
  if (url === null) return 'path';
  const method = textOf(request.method);
  if (!ROUTES.some((route) => route.method === method && route.path.test(url.pathname))) {
    return 'route';
  }
  if (method === 'GET') return null;
  const body = request.body === '' ? {} : jsonOf(request.body);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return 'body';
  const starts = url.pathname === START;
  if (starts && (body.model !== config.model || body.routingMode !== undefined)) return 'model';
  if (MODEL_KEYS.some((key) => body[key] !== undefined && body[key] !== config.model))
    return 'model';
  if (starts && config.provider !== undefined && body.provider !== config.provider) return 'model';
  if (!starts && !COMMANDS.test(url.pathname)) return null;
  if (state.modelCalls >= config.maxModelRequests) return 'request limit';
  state.modelCalls += 1;
  return null;
}

async function signIn(config, signal) {
  if (config.auth.token !== undefined) return config.auth.token;
  const response = await fetch(`${config.backendOrigin}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: config.auth.email, password: config.auth.password }),
    redirect: 'error',
    signal,
  });
  const body = await response.json().catch(() => null);
  const token = body?.tokens?.accessToken ?? body?.accessToken;
  if (!response.ok || typeof token !== 'string') throw new Error('sign-in was refused');
  return token;
}

/** Answers one request line. `reply` writes a message back into the container. */
export function createBroker(config, signal) {
  const state = { modelCalls: 0, refused: [] };
  let token = null;
  const refuse = (reply, id, status, code) => {
    reply({ t: 'head', id, status, headers: { 'content-type': 'application/json' } });
    reply({ t: 'data', id, b64: Buffer.from(JSON.stringify({ code })).toString('base64') });
    reply({ t: 'end', id });
  };
  const handle = async (request, reply) => {
    const { id } = request;
    const refusal = refusalOf(request, config, state);
    if (refusal !== null) {
      if (state.refused.length < REFUSED_MAX) {
        state.refused.push(
          `${textOf(request.method)} ${textOf(request.path).slice(0, 120)} (${refusal})`,
        );
      }
      return refuse(reply, id, 403, 'HEAL_BROKER_REFUSED');
    }
    try {
      token ??= signIn(config, signal);
      const headers = Object.fromEntries(
        PASSED_HEADERS.filter((name) => typeof request.headers?.[name] === 'string').map((name) => [
          name,
          request.headers[name],
        ]),
      );
      const response = await fetch(`${config.backendOrigin}${request.path}`, {
        method: request.method,
        headers: { ...headers, authorization: `Bearer ${await token}` },
        body: request.method === 'GET' ? undefined : request.body,
        redirect: 'error',
        signal,
      });
      if (response.status === 401) token = null;
      const type = response.headers.get('content-type') ?? 'application/json';
      reply({ t: 'head', id, status: response.status, headers: { 'content-type': type } });
      for await (const chunk of response.body ?? []) {
        reply({ t: 'data', id, b64: Buffer.from(chunk).toString('base64') });
      }
      reply({ t: 'end', id });
    } catch {
      token = null;
      refuse(reply, id, 502, 'HEAL_BROKER_UNREACHABLE');
    }
  };
  return { handle, state };
}
