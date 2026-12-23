// One process that stands in for everything this stack does not run:
//   connector-service   which models exist, their keys and prices
//   the model provider  Ollama Cloud and Gemini wire formats; answers come from planner.mjs and writer.mjs
//   memory-service      a user with nothing saved
//   every other service 503, so a caller takes its own "that service is down" path
// Control routes for testers: GET /__fake/log, POST /__fake/plan, DELETE /__fake/plan, POST /__fake/answer,
// POST /__fake/watch `{ words }` and GET /__fake/leaks: every model request is searched whole for the watched words
// (made-up passwords), and the leaks list says which kind of call held one, never the word itself.
// and POST /__fake/turn for one turn of a conversation: `{ message, plan, archive, near, slowMs }`, where `archive` is the
// answer of the archive model and `near` a word the prompt must hold.
import http from 'node:http';

import { loadCases, planKey, planTurn, readTurn } from './planner.mjs';
import { writeAnswer } from './writer.mjs';

const PORT = 8080;
const LOG_LIMIT = 400;
const ANSWER_LIMIT = 1_000;
const BODY_LIMIT = 40_000_000;
const serviceToken = `Service ${process.env.SERVICE_TOKEN ?? ''}`;
const cases = loadCases(process.env.CASES_DIR ?? '/app/cases');
const scripted = new Map();
/** What a writer or edit planner says, given by a tester: `{ when: [words the prompt holds], text }`. */
const answers = [];
const log = [];
let slowMs = 0;
/** Plans for one turn, whose words may arrive with the password hidden: for whole conversations, kept a minute and a half. */
const turnPlans = [];
const TURN_PLAN_MS = 90_000;
const HIDDEN = /SECRET_\d+|\[password hidden\]/giu;
/** Made-up passwords a tester watches for, and the model calls that held one (the number of the word, never the word). */
const watched = [];
const leaks = [];

function checkLeaks(body, path) {
  const whole = JSON.stringify(body);
  const text = `${whole}\n${whole.replaceAll(/\\u([\da-f]{4})/giu, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))}`;
  for (const [number, word] of watched.entries()) {
    const at = text.indexOf(word);
    // The words are made up by the tester, so a piece of the text around one may be kept to see where it came from.
    if (at !== -1)
      leaks.push({
        at: new Date().toISOString(),
        path,
        word: number,
        around: text.slice(Math.max(0, at - 160), at + word.length + 60),
      });
  }
}

/** The newest turn plan these words fit, a hidden password standing for anything. */
function turnPlanOf(message, part, prompt) {
  const words = planKey(message)
    .split(HIDDEN)
    .map((piece) => piece.replaceAll(/[$()*+./?[\\\]^{|}]/gu, String.raw`\$&`));
  const fits = new RegExp(`^${words.join('.+')}$`, 'su');
  return turnPlans.findLast(
    (one) =>
      one[part] !== undefined &&
      Date.now() - one.at < TURN_PLAN_MS &&
      prompt.includes(one.near) &&
      fits.test(one.key),
  );
}

const model = (provider, modelKey, displayName, prices = {}) => ({
  provider,
  modelKey,
  displayName,
  isLocal: false,
  modalitiesIn: ['TEXT', 'IMAGE_INPUT'],
  modalitiesOut: ['TEXT'],
  contextWindowTokens: 128_000,
  maxOutputTokens: 32_000,
  exposure: 'EXPOSED',
  kind: 'CHAT',
  promptCaching: false,
  ...prices,
});
const MODELS = [
  model('OLLAMA', 'glm-5.2', 'GLM 5.2 (scripted)'),
  model('OLLAMA', 'kimi-k2.6', 'Kimi K2.6 (scripted)'),
  model('OLLAMA', 'minimax-m2.5', 'MiniMax M2.5 (scripted)'),
  model('OLLAMA', 'gpt-oss:120b', 'GPT-OSS 120B (scripted)'),
  model('OLLAMA', 'gemma4:31b', 'Gemma 4 31B (scripted)'),
  model('GEMINI', 'gemini-3.5-flash-lite', 'Gemini 3.5 Flash Lite (scripted)', {
    inputCostPerMTokMicroUsd: 100_000,
    outputCostPerMTokMicroUsd: 400_000,
  }),
  model('GEMINI', 'gemini-3.6-flash', 'Gemini 3.6 Flash (scripted)', {
    inputCostPerMTokMicroUsd: 300_000,
    outputCostPerMTokMicroUsd: 2_500_000,
  }),
];
const BASE_URLS = { OLLAMA: 'http://fake:8080/api', GEMINI: 'http://fake:8080/v1beta/openai' };

function remember(entry) {
  log.push({ at: new Date().toISOString(), ...entry });
  if (log.length > LOG_LIMIT) log.shift();
}

function send(response, status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  response.writeHead(status, { 'Content-Type': 'application/json' });
  response.end(text);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new Error('body too large');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text === '' ? {} : JSON.parse(text);
}

const textOf = (content) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => part.text ?? '').join('\n')
      : '';

/** `{ system, user }` of any of the three wire formats. */
function promptOf(body) {
  const messages = body.messages ?? [
    ...(body.systemInstruction === undefined
      ? []
      : [{ role: 'system', content: body.systemInstruction.parts }]),
    ...(body.contents ?? []).map(({ role, parts }) => ({
      role: role === 'model' ? 'assistant' : role,
      content: parts,
    })),
  ];
  const last = messages.findLast(({ role }) => role === 'user');
  return {
    system: messages
      .filter(({ role }) => role === 'system')
      .map(({ content }) => textOf(content))
      .join('\n'),
    user: textOf(last?.content),
  };
}

/** The router's own question: pick one of the listed deployments. */
function routerDecision(prompt) {
  const list = [...prompt.matchAll(/^- (\S+) \((\S+): ([^)]+)\)/gmu)].map(([, id, provider]) => ({
    id,
    provider,
  }));
  const pick = list.find(({ provider }) => provider.startsWith('OLLAMA')) ?? list[0];
  const workflows = (/^AVAILABLE WORKFLOWS: (.*)$/mu.exec(prompt)?.[1] ?? '').split(', ');
  return JSON.stringify({
    deploymentId: pick?.id ?? 'none',
    workflow: workflows.find((name) => /DIRECT|CHAT|SIMPLE|SINGLE/u.test(name)) ?? workflows[0],
    confidence: 0.95,
    reasonCodes: ['scripted'],
  });
}

function answerFor(body, modelId) {
  const { system, user } = promptOf(body);
  const all = `${system}\n${user}`;
  if (all.includes('You classify ONE chat turn')) {
    const { message, items } = readTurn(all);
    const own = turnPlanOf(message, 'plan', all);
    const { by, answer } = planTurn(all, {
      scripted: own === undefined ? scripted : new Map([[planKey(message), own.plan]]),
      cases,
    });
    remember({
      lane: 'planner',
      by,
      model: modelId,
      message,
      handles: items.map(({ handle, name }) => `${handle}=${name}`),
      answer,
    });
    return JSON.stringify(answer);
  }
  if (all.includes('A chat has an uploaded archive.')) {
    const latest = /^LATEST message:\n"""([\s\S]*?)"""$/mu.exec(all)?.[1] ?? '';
    const own = turnPlanOf(latest, 'archive', all);
    if (own !== undefined) {
      remember({
        lane: 'archive',
        model: modelId,
        message: latest,
        prompt: all.slice(0, 900),
        answer: own.archive,
      });
      return JSON.stringify(own.archive);
    }
  }
  if (all.includes('You are a routing engine')) {
    const text = routerDecision(all);
    remember({ lane: 'router', model: modelId, answer: text });
    return text;
  }
  const given = answers.find(({ when }) => when.every((words) => all.includes(words)));
  const { lane, text } =
    given === undefined
      ? writeAnswer({ system, user })
      : { lane: 'scripted-answer', text: given.text };
  remember({
    lane,
    model: modelId,
    system: system.slice(0, 600),
    prompt: user.slice(0, 600),
    answer: text.slice(0, 600),
  });
  return text;
}

const tokens = (text) => Math.max(1, Math.ceil(text.length / 4));

/** Two pieces, so a stream really has more than one event. */
function pieces(text) {
  const half = Math.ceil(text.length / 2);
  return [text.slice(0, half), text.slice(half)].filter((part) => part !== '');
}

function sendOllama(response, body, text) {
  const usage = {
    done: true,
    done_reason: 'stop',
    prompt_eval_count: tokens(JSON.stringify(body)),
    eval_count: tokens(text),
  };
  const line = (content, rest) => ({
    model: body.model,
    created_at: new Date().toISOString(),
    message: { role: 'assistant', content },
    ...rest,
  });
  if (body.stream !== true) return send(response, 200, line(text, usage));
  response.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  for (const part of pieces(text))
    response.write(`${JSON.stringify(line(part, { done: false }))}\n`);
  return response.end(`${JSON.stringify(line('', usage))}\n`);
}

function sendOpenAi(response, body, text) {
  const usage = {
    prompt_tokens: tokens(JSON.stringify(body)),
    completion_tokens: tokens(text),
    total_tokens: tokens(JSON.stringify(body)) + tokens(text),
  };
  const base = { id: 'fake-1', created: 0, model: body.model };
  if (body.stream !== true) {
    return send(response, 200, {
      ...base,
      object: 'chat.completion',
      usage,
      choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }],
    });
  }
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const event = (value) =>
    response.write(
      `data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', ...value })}\n\n`,
    );
  for (const part of pieces(text))
    event({
      choices: [{ index: 0, delta: { role: 'assistant', content: part }, finish_reason: null }],
    });
  event({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage });
  return response.end('data: [DONE]\n\n');
}

function sendGemini(response, body, text, isStream) {
  const value = {
    candidates: [{ index: 0, finishReason: 'STOP', content: { role: 'model', parts: [{ text }] } }],
    usageMetadata: {
      promptTokenCount: tokens(JSON.stringify(body)),
      candidatesTokenCount: tokens(text),
    },
  };
  if (!isStream) return send(response, 200, value);
  response.writeHead(200, { 'Content-Type': 'text/event-stream' });
  return response.end(`data: ${JSON.stringify(value)}\n\n`);
}

async function provider(request, response, url) {
  const native = /^\/v1beta\/models\/([^:]+):(\w+)$/u.exec(url.pathname);
  const isOllama = url.pathname === '/api/chat';
  if (!isOllama && url.pathname !== '/v1beta/openai/chat/completions' && native === null)
    return false;
  const body = await readJson(request);
  checkLeaks(body, url.pathname);
  const text = answerFor(body, body.model ?? native?.[1]);
  const asked = turnPlans.findLast(
    (one) =>
      one.slowMs > 0 &&
      Date.now() - one.at < TURN_PLAN_MS &&
      planKey(JSON.stringify(body)).includes(one.key),
  );
  const waitMs = Math.max(slowMs, asked?.slowMs ?? 0);
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  if (isOllama) sendOllama(response, body, text);
  else if (native === null) sendOpenAi(response, body, text);
  else sendGemini(response, body, text, native[2] === 'streamGenerateContent');
  return true;
}

async function connector(request, response, url) {
  const route = url.pathname.replace('/api/v1/internal/connectors', '');
  const now = new Date().toISOString();
  const name = (url.searchParams.get('provider') ?? '').toUpperCase();
  switch (route) {
    case '/config':
      return BASE_URLS[name] === undefined
        ? send(response, 404, { message: `No connector for ${name}` })
        : send(response, 200, {
            provider: name,
            apiKey: 'scripted-model-has-no-key',
            baseUrl: BASE_URLS[name],
          });
    case '/models-snapshot':
      return send(response, 200, { models: MODELS, generatedAt: now });
    case '/health-snapshot':
      return send(response, 200, {
        connectors: Object.keys(BASE_URLS).map((key) => ({ provider: key, status: 'HEALTHY' })),
        generatedAt: now,
      });
    case '/payg-policy':
      return send(response, 200, { providers: { OLLAMA: false, GEMINI: true } });
    case '/models/validate-exposed': {
      const { pairs = [] } = await readJson(request);
      const known = new Set(MODELS.map((one) => `${one.provider}/${one.modelKey}`));
      return send(response, 200, {
        valid: pairs.filter((pair) => known.has(`${pair.provider}/${pair.model}`)),
      });
    }
    case '/credit-headroom':
      return send(response, 200, { known: true, remainingMicroUsd: null });
    case '/models/output-limit':
      return send(response, 200, { updated: 0 });
    case '/models/unavailable':
      return send(response, 200, { counted: 0, retired: 0 });
    default:
      return send(response, 404, { message: 'not scripted' });
  }
}

async function control(request, response, url) {
  if (url.pathname === '/__fake/health')
    return send(response, 200, { ok: true, cases: cases.size, scripted: scripted.size });
  if (url.pathname === '/__fake/log') {
    const last = Number(url.searchParams.get('last') ?? 50);
    const lane = url.searchParams.get('lane');
    return send(
      response,
      200,
      log.filter((entry) => lane === null || entry.lane === lane).slice(-last),
    );
  }
  if (url.pathname === '/__fake/watch' && request.method === 'POST') {
    const { words } = await readJson(request);
    if (!Array.isArray(words) || words.some((word) => typeof word !== 'string' || word === ''))
      return send(response, 400, { message: 'send { words: [text] }' });
    watched.splice(0, watched.length, ...words);
    leaks.length = 0;
    return send(response, 200, { watching: watched.length });
  }
  if (url.pathname === '/__fake/leaks')
    return send(response, 200, { watching: watched.length, leaks });
  if (url.pathname === '/__fake/slow' && request.method === 'POST') {
    slowMs = Math.min(60_000, Math.max(0, Number((await readJson(request)).ms ?? 0)));
    return send(response, 200, { slowMs });
  }
  if (url.pathname === '/__fake/answer' && request.method === 'POST') {
    const { when, text } = await readJson(request);
    if (!Array.isArray(when) || when.length === 0 || typeof text !== 'string')
      return send(response, 400, { message: 'send { when: [words], text }' });
    answers.unshift({ when, text });
    answers.splice(ANSWER_LIMIT);
    return send(response, 200, { answers: answers.length });
  }
  if (url.pathname === '/__fake/turn' && request.method === 'POST') {
    const { message, plan, archive, near = '', slowMs: ms = 0 } = await readJson(request);
    if (typeof message !== 'string' || typeof near !== 'string')
      return send(response, 400, { message: 'send { message, plan, archive, near, slowMs }' });
    turnPlans.push({
      key: planKey(message),
      at: Date.now(),
      plan,
      archive,
      near,
      slowMs: Math.min(20_000, Number(ms) || 0),
    });
    if (turnPlans.length > LOG_LIMIT) turnPlans.shift();
    return send(response, 200, { turnPlans: turnPlans.length });
  }
  if (url.pathname !== '/__fake/plan') return send(response, 404, { message: 'no such control' });
  if (request.method === 'DELETE') scripted.clear();
  if (request.method === 'POST') {
    const { message, plan, near } = await readJson(request);
    if (typeof message !== 'string' || plan === null || typeof plan !== 'object')
      return send(response, 400, { message: 'send { message, plan }' });
    // `near`: only for a chat that lists this file, so a tester's "pdf" is not everybody's.
    scripted.set(
      typeof near === 'string' ? `${planKey(message)}\n${near}` : planKey(message),
      plan,
    );
  }
  return send(response, 200, { scripted: [...scripted.keys()] });
}

async function handle(request, response) {
  const url = new URL(request.url, 'http://fake');
  if (url.pathname.startsWith('/__fake/')) return control(request, response, url);
  if (await provider(request, response, url)) return undefined;
  if (request.headers.authorization !== serviceToken) {
    remember({ lane: 'refused', path: url.pathname });
    return send(response, 401, { message: 'service token required' });
  }
  if (url.pathname.startsWith('/api/v1/internal/connectors'))
    return connector(request, response, url);
  if (url.pathname === '/api/v1/internal/memories/retrieve')
    return send(response, 200, { memories: [], contextItems: [] });
  if (url.pathname === '/api/v1/internal/context-packs/for-chat')
    return send(response, 200, { packs: [] });
  remember({ lane: 'not-in-this-stack', method: request.method, path: url.pathname });
  return send(response, 503, { message: `Not part of the file studio stack: ${url.pathname}` });
}

http
  .createServer((request, response) => {
    handle(request, response).catch((error) => {
      remember({
        lane: 'error',
        path: request.url,
        error: String(error?.stack ?? error).slice(0, 800),
      });
      if (!response.headersSent) send(response, 500, { message: 'scripted fake failed' });
      else response.end();
    });
  })
  .listen(PORT, '0.0.0.0', () =>
    process.stdout.write(
      `scripted fake on ${String(PORT)}, ${String(cases.size)} known requests\n`,
    ),
  );
