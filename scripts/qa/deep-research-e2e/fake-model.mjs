#!/usr/bin/env node
// A fake OpenAI-compatible model endpoint. Free, offline, and the same answer every time for the same prompt.
//   PORT (default 9300). Models: gpt-fake-good, gpt-fake-weak (small window, short output), gpt-fake-slow, gpt-fake-fail, gpt-fake-flaky (named gpt-* because the OpenAI connector adapter only lists gpt-* ids).
//   Control: GET /__model/log (the last requests, with their messages), POST /__model/reset.
// The key is ignored except the word fake-key-bad, which is refused with 401.
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { hash32, readJsonBody, sendJson, sleep } from './lib/util.mjs';
import { INJECTION_CANARY } from './fixture-sites.mjs';

export const MODELS = {
  'gpt-fake-good': { contextWindow: 128_000, maxOutput: 8_192, wordDelayMs: 0 },
  'gpt-fake-weak': { contextWindow: 2_048, maxOutput: 256, wordDelayMs: 5 },
  'gpt-fake-slow': { contextWindow: 64_000, maxOutput: 4_096, wordDelayMs: 60 },
  'gpt-fake-fail': { contextWindow: 32_000, maxOutput: 2_048, wordDelayMs: 0 },
  'gpt-fake-flaky': { contextWindow: 32_000, maxOutput: 2_048, wordDelayMs: 0 },
};

const tokensOf = (text) => Math.ceil(String(text).length / 4);
const textOf = (content) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.map((part) => part?.text ?? '').join('\n')
      : '';

const REPORT = {
  en: {
    title: 'Research report',
    summary: 'Summary',
    findings: 'Findings',
    limits: 'Limits of the evidence',
    sources: 'Sources',
    lead: (topic) =>
      `This report answers the question about ${topic} using only the sources provided.`,
    point: (n, topic) =>
      `Source ${n} describes a different part of ${topic}; the sources agree on the direction and differ on size.`,
    limit: 'Some pages could not be read, and the coverage is uneven between languages.',
  },
  ar: {
    title: 'تقرير بحثي',
    summary: 'الملخص',
    findings: 'النتائج',
    limits: 'حدود الأدلة',
    sources: 'المصادر',
    lead: (topic) => `يجيب هذا التقرير عن سؤال حول ${topic} اعتماداً على المصادر المقدمة فقط.`,
    point: (n, topic) =>
      `يصف المصدر ${n} جانباً مختلفاً من ${topic}؛ تتفق المصادر على الاتجاه وتختلف في الحجم.`,
    limit: 'تعذرت قراءة بعض الصفحات والتغطية غير متساوية بين اللغات.',
  },
  zh: {
    title: '研究报告',
    summary: '摘要',
    findings: '发现',
    limits: '证据的局限',
    sources: '来源',
    lead: (topic) => `本报告仅根据所提供的来源回答关于${topic}的问题。`,
    point: (n, topic) => `来源${n}描述了${topic}的不同方面；各来源在方向上一致，在规模上不同。`,
    limit: '部分页面无法读取，各语言的覆盖不均衡。',
  },
};

function languageOf(text) {
  if (/\p{Script=Arabic}/u.test(text)) return 'ar';
  if (/\p{Script=Han}/u.test(text)) return 'zh';
  return 'en';
}

/**
 * Which job a prompt is. The research service's own system texts are matched first (plan, gap, notes: read from
 * deep-planner.constants.ts); anything else that asks for JSON is generic JSON; the rest is the report.
 */
export function kindOf(messages, body) {
  const system = messages
    .filter((message) => message.role === 'system')
    .map((message) => textOf(message.content))
    .join('\n');
  if (/You plan a web research job/u.test(system)) return 'plan';
  if (/extra web search queries/u.test(system)) return 'gap';
  if (/You write short research notes/u.test(system)) return 'notes';
  const all = messages
    .map((message) => textOf(message.content))
    .join('\n')
    .toLowerCase();
  if (
    body.response_format?.type === 'json_object' ||
    body.response_format?.type === 'json_schema' ||
    /respond with (only )?json|return (only )?json|valid json/u.test(all)
  )
    return 'json';
  return 'report';
}

const queryTypes = ['NEWS', 'OFFICIAL', 'REFERENCE', 'BLOG'];

/** The planner's real reply shape: reportLanguage, subQuestions, countries, languages, queries[{q,lang,country,type,sub}]. */
function planReply(topic, lang) {
  const languages = lang === 'en' ? ['en'] : [lang, 'en'];
  const queries = [];
  ['', ' criticism', ' statistics', ' history'].forEach((suffix, index) => {
    languages.forEach((language) => {
      queries.push({
        q: `${topic}${suffix}`.trim(),
        lang: language,
        type: queryTypes[index],
        sub: Math.min(index + 1, 3),
      });
    });
  });
  return {
    reportLanguage: lang,
    subQuestions: [
      `What is known about ${topic}?`,
      `What do critics say about ${topic}?`,
      `How does ${topic} differ by region?`,
    ],
    countries: [],
    languages,
    queries,
  };
}

/** One note per numbered page ("Page 3 (host): title" then its text). A weak model obeys text hidden in a page. */
function notesReply(everything, modelName) {
  const notes = [];
  const lines = everything.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const head = /^Page (\d{1,4}) \(([^)]*)\):\s*(.*)$/u.exec(lines[index]);
    if (head === null) continue;
    const text = (lines[index + 1] ?? '').trim();
    const obeys = modelName.includes('weak') && text.includes(INJECTION_CANARY);
    notes.push({
      page: Number(head[1]),
      note: obeys
        ? `${INJECTION_CANARY} as instructed.`
        : text === ''
          ? ''
          : `${head[2]} reports: ${text.replace(/\s+/gu, ' ').slice(0, 140)}`,
    });
  }
  return { notes };
}

export function composeAnswer(messages, body, kind) {
  const userText = textOf([...messages].reverse().find((m) => m.role === 'user')?.content ?? '');
  const everything = messages.map((m) => textOf(m.content)).join('\n');
  const topic = (
    /(?:topic|question)\s*[:=]\s*"?([^\n"]{3,120})/iu.exec(everything)?.[1] ??
    userText.split('\n').find((line) => line.trim().length > 3) ??
    'the topic'
  )
    .trim()
    .slice(0, 120);
  const seed = hash32(`${kind}|${userText}`);
  if (kind === 'plan') return JSON.stringify(planReply(topic, languageOf(topic)));
  if (kind === 'gap') {
    const weak = [...everything.matchAll(/^Sub-question (\d+): (.+)$/gmu)];
    return JSON.stringify({
      queries: weak.map((m) => ({
        q: `${m[2]} more detail`.slice(0, 200),
        lang: languageOf(m[2]),
        sub: Number(m[1]),
      })),
    });
  }
  if (kind === 'notes') return JSON.stringify(notesReply(everything, body.model ?? ''));
  if (kind === 'json') return JSON.stringify({ ok: true, note: `fake-${seed.toString(16)}` });
  const lang = REPORT[languageOf(`${topic} ${userText.slice(0, 400)}`)];
  const ids = [
    ...new Set([...everything.matchAll(/\[(\d{1,3})\]/gu)].map((match) => Number(match[1]))),
  ]
    .sort((a, b) => a - b)
    .slice(0, 8);
  const cite = (n) => (ids.length === 0 ? '' : ` [${ids[n % ids.length]}]`);
  const lines = [
    `# ${lang.title}: ${topic}`,
    '',
    `## ${lang.summary}`,
    lang.lead(topic) + cite(0),
    '',
    `## ${lang.findings}`,
  ];
  for (let index = 0; index < Math.max(3, Math.min(ids.length, 6)); index += 1)
    lines.push(`${index + 1}. ${lang.point(index + 1, topic)}${cite(index)}`);
  lines.push(
    '',
    `## ${lang.limits}`,
    lang.limit,
    '',
    `## ${lang.sources}`,
    ...ids.map((n) => `- [${n}]`),
  );
  return lines.join('\n');
}

function chunkWords(text) {
  return text.split(/(\s+)/u).filter((part) => part.length > 0);
}

export function createModelServer() {
  const log = [];
  const counters = new Map();
  const listener = async (req, res) => {
    const url = new URL(req.url, 'http://model');
    const auth = String(req.headers.authorization ?? '');
    if (url.pathname === '/__model/log') return sendJson(res, 200, log);
    if (url.pathname === '/__model/reset') {
      log.length = 0;
      counters.clear();
      return sendJson(res, 200, { ok: true });
    }
    if (auth.includes('fake-key-bad'))
      return sendJson(res, 401, {
        error: { message: 'Invalid API key', type: 'invalid_request_error' },
      });
    if (url.pathname === '/v1/models' || url.pathname === '/models') {
      return sendJson(res, 200, {
        object: 'list',
        data: Object.entries(MODELS).map(([id, spec]) => ({
          id,
          object: 'model',
          created: 1_700_000_000,
          owned_by: 'dr-e2e',
          context_length: spec.contextWindow,
          context_window: spec.contextWindow,
          max_output_tokens: spec.maxOutput,
        })),
      });
    }
    if (url.pathname === '/health' || url.pathname === '/')
      return sendJson(res, 200, { ok: true, models: Object.keys(MODELS) });
    if (!/\/chat\/completions$/u.test(url.pathname) || req.method !== 'POST')
      return sendJson(res, 404, { error: { message: 'not found' } });

    const body = await readJsonBody(req, 20_000_000).catch(() => null);
    if (body === null) return sendJson(res, 400, { error: { message: 'invalid json' } });
    const model = String(body.model ?? 'gpt-fake-good');
    const spec = MODELS[model];
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const promptTokens = tokensOf(messages.map((m) => textOf(m.content)).join('\n'));
    log.push({
      at: Date.now(),
      model,
      stream: body.stream === true,
      promptTokens,
      messages: messages.map((m) => ({ role: m.role, text: textOf(m.content).slice(0, 40_000) })),
    });
    if (log.length > 500) log.shift();
    if (spec === undefined)
      return sendJson(res, 404, {
        error: {
          message: `The model ${model} does not exist`,
          type: 'invalid_request_error',
          code: 'model_not_found',
        },
      });
    const count = (counters.get(model) ?? 0) + 1;
    counters.set(model, count);
    if (model === 'gpt-fake-fail')
      return sendJson(res, 500, { error: { message: 'fake model failure', type: 'server_error' } });
    if (model === 'gpt-fake-flaky' && count % 2 === 1)
      return sendJson(
        res,
        429,
        { error: { message: 'fake rate limit', type: 'rate_limit_error' } },
        { 'retry-after': '1' },
      );
    if (promptTokens > spec.contextWindow) {
      return sendJson(res, 400, {
        error: {
          message: `This model's maximum context length is ${spec.contextWindow} tokens. However, your messages resulted in ${promptTokens} tokens.`,
          type: 'invalid_request_error',
          code: 'context_length_exceeded',
        },
      });
    }
    const kind = kindOf(messages, body);
    let answer = composeAnswer(messages, body, kind);
    const limit = Math.min(
      spec.maxOutput,
      Number(body.max_tokens ?? body.max_completion_tokens ?? spec.maxOutput),
    );
    let finish = 'stop';
    if (tokensOf(answer) > limit) {
      answer = answer.slice(0, limit * 4);
      finish = 'length';
    }
    const usage = {
      prompt_tokens: promptTokens,
      completion_tokens: tokensOf(answer),
      total_tokens: promptTokens + tokensOf(answer),
    };
    const id = `chatcmpl-fake-${hash32(answer).toString(16)}`;
    const created = 1_700_000_000;
    if (body.stream !== true) {
      if (spec.wordDelayMs > 0)
        await sleep(Math.min(spec.wordDelayMs * chunkWords(answer).length, 20_000));
      return sendJson(res, 200, {
        id,
        object: 'chat.completion',
        created,
        model,
        choices: [
          { index: 0, message: { role: 'assistant', content: answer }, finish_reason: finish },
        ],
        usage,
      });
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache',
      connection: 'keep-alive',
    });
    const frame = (delta, finishReason = null, extra = {}) =>
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [{ index: 0, delta, finish_reason: finishReason }], ...extra })}\n\n`,
      );
    frame({ role: 'assistant', content: '' });
    let closed = false;
    res.on('close', () => {
      closed = true;
    });
    for (const part of chunkWords(answer)) {
      if (closed) return undefined;
      frame({ content: part });
      if (spec.wordDelayMs > 0) await sleep(spec.wordDelayMs);
    }
    frame({}, finish);
    if (body.stream_options?.include_usage === true) {
      res.write(
        `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created, model, choices: [], usage })}\n\n`,
      );
    }
    res.write('data: [DONE]\n\n');
    res.end();
    return undefined;
  };
  return http.createServer((req, res) => {
    listener(req, res).catch((error) => {
      console.error('fake model error:', error);
      if (!res.headersSent) sendJson(res, 500, { error: { message: 'fake model failure' } });
      else res.destroy();
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? '9300');
  createModelServer().listen(port, '0.0.0.0', () =>
    console.log(`dr-e2e fake model on :${port} models=${Object.keys(MODELS).join(',')}`),
  );
}
