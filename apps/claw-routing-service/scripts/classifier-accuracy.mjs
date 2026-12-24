// Sends file-request cases to the real turn-intent model and prints how often it reads them right.
// It uses the service's own prompt, schema and gate, so the number is what a user gets.
//
//   node apps/claw-routing-service/scripts/classifier-accuracy.mjs --dry-run      no network, no cost
//   OLLAMA_API_KEY=... node apps/claw-routing-service/scripts/classifier-accuracy.mjs      100 paid calls
//
//   … --export <file.json>      writes the cases, to send them through the real chat; no network, no cost
//
// Options: --limit <cases> (100), --parallel <calls> (2). FILE_CLASSIFIER_URL and FILE_CLASSIFIER_MODEL
// replace the Ollama Cloud address and the service's preferred model. The key is never printed.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const routing = path.join(repo, 'apps/claw-routing-service/src/modules/routing');
const TIMEOUT_MS = 30_000;
const HANDLES = { att: 'ATT', old: 'FILE', made: 'FILE', link: 'LINK' };
const IMAGES = { jpg: 'image/jpeg', png: 'image/png', heic: 'image/heic', webp: 'image/webp' };

async function loadService() {
  const { createJiti } = await import('jiti');
  const source = (name) => path.join(repo, `packages/${name}/src/index.ts`);
  const jiti = createJiti(import.meta.url, {
    alias: {
      '@claw/shared-utilities': source('shared-utilities'),
      '@claw/shared-types': source('shared-types'),
      '@claw/shared-settings': source('shared-settings'),
    },
  });
  const read = (file) => jiti.import(path.join(routing, file));
  const turn = await read('utilities/turn-intent.utility.ts');
  const { parseFileManifest } = await read('utilities/file-manifest.utility.ts');
  const { fileUnderstandingSettings: s } = await read('settings/file-understanding.settings.ts');
  const adapter = await read('constants/router-adapter.constants.ts');
  const intent = await read('constants/turn-intent.constants.ts');
  const limits = {
    enabled: true,
    maxOps: s.fileIntentMaxOps.default,
    maxSources: s.fileIntentMaxSources.default,
    askConfidence: s.fileIntentAskConfidencePercent.default / 100,
    fallbackMaxChars: s.fileFallbackMaxChars.default,
    fallbackMaxWords: s.fileFallbackMaxWords.default,
    fallbackMaxCreateWords: s.fileFallbackMaxCreateWords.default,
  };
  return { ...turn, parseFileManifest, limits, adapter, intent };
}

/** The same cases every time: every language in turn, half file requests, half ordinary messages. */
function pick(groups, limit) {
  const queues = Object.entries(groups).map(([language, rows], group) => {
    // Another place to start in every language, so the kinds of request are mixed.
    const order = (list) =>
      [...list.slice((group * 3) % list.length), ...list].slice(0, list.length);
    return {
      language,
      files: order(rows.filter((row) => row[2] !== 'chat')),
      chat: order(rows.filter((row) => row[2] === 'chat')),
    };
  });
  const picked = [];
  for (let round = 0; picked.length < limit; round += 1) {
    const before = picked.length;
    for (const [index, queue] of queues.entries()) {
      const row = ((round + index) % 2 === 0 ? queue.files : queue.chat).shift();
      if (row !== undefined && picked.length < limit) picked.push([queue.language, ...row]);
    }
    if (picked.length === before && queues.every((q) => q.files.length + q.chat.length === 0))
      break;
  }
  return picked;
}

function requestOf(service, message, chat) {
  const counts = {};
  const items = chat
    .split(' + ')
    .filter((part) => part.includes(':'))
    .map((part) => {
      const at = part.indexOf(':');
      const handle = HANDLES[part.slice(0, at)];
      counts[handle] = (counts[handle] ?? 0) + 1;
      return { handle: `${handle}${counts[handle]}`, name: part.slice(at + 1) };
    });
  const attached = items.filter((item) => item.handle.startsWith('ATT'));
  const answered = chat === 'text' || chat.includes('old:');
  return {
    message,
    fileManifest: service.parseFileManifest({ items }),
    previousTurnKind: chat.includes('made:') ? 'FILE' : answered ? 'TEXT' : undefined,
    attachmentMimeTypes: attached.map(
      ({ name }) => IMAGES[name.split('.').at(-1)] ?? 'application/octet-stream',
    ),
  };
}

/** What the turn would do, in the notation of the case table. */
function written(answer) {
  const file = answer.fileIntent;
  if (file === undefined || file.action === 'answer_only') {
    return answer.intent === 'FILE' ? `new>${answer.fileFormat ?? '?'}` : 'chat';
  }
  if (file.action === 'ask' || file.action === 'refuse') return file.action;
  const format = file.outputFormats.join();
  if (file.sources.length === 0) return `new>${format}`;
  return `${file.sources.join()}${file.action === 'edit' ? '~' : '>'}${format}`;
}

async function ask({ adapter }, { url, key, model }, prompt) {
  const response = await fetch(`${url}${adapter.OLLAMA_CHAT_PATH}`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      messages: [{ role: 'user', content: prompt }],
      stream: false,
      format: adapter.OLLAMA_JSON_FORMAT,
      think: false,
      options: {
        temperature: adapter.ROUTER_TEMPERATURE,
        num_predict: adapter.ROUTER_MAX_OUTPUT_TOKENS,
      },
    }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()).message?.content ?? '';
}

/** One case in words a person, or a browser script, can act on. */
function describeCase([language, message, chat, wanted], index) {
  const when = {
    att: 'attached to this message',
    old: 'sent earlier, with a text answer after it',
    made: 'made by the last answer',
    link: 'a link in the chat',
  };
  const files = chat
    .split(' + ')
    .filter((part) => part.includes(':'))
    .map((part) => ({
      name: part.slice(part.indexOf(':') + 1),
      when: when[part.slice(0, part.indexOf(':'))],
    }));
  const previousAnswer = chat.includes('made:')
    ? 'file'
    : chat === 'text' || chat.includes('old:')
      ? 'text'
      : 'none';
  const [, source, sign, format] = /^(.*?)([>~])(.*)$/u.exec(wanted) ?? [];
  const result = { new: 'new file', THREAD: 'the last answer as a file' };
  const expected =
    format === undefined
      ? { result: 'chat', fileMade: false }
      : {
          result: sign === '~' ? 'the file, smaller' : (result[source] ?? 'the file, converted'),
          fileMade: true,
          format,
        };
  return { id: index + 1, language, message, files, previousAnswer, expected, code: wanted };
}

function verdictOf(wanted, got) {
  if (got === wanted) return 'right';
  if (got === 'unusable') return 'unusable';
  if (wanted === 'chat') return got === 'ask' || got === 'refuse' ? got : 'false file';
  return got === 'chat' ? 'missed' : got === 'ask' || got === 'refuse' ? got : 'wrong file';
}

async function runCase(service, target, [language, message, chat, wanted]) {
  const request = requestOf(service, message, chat);
  const prompt = service.buildTurnIntentPrompt(request, service.limits.maxSources);
  const startedAt = performance.now();
  let got = 'unusable';
  let note = '';
  try {
    const checked = service.validateTurnIntentAnswer(await ask(service, target, prompt));
    if (checked.valid)
      got = written(service.applyFileIntent(checked.decision, request, service.limits));
    else note = checked.rejection;
  } catch (error) {
    note = error instanceof Error ? error.message : 'failed';
  }
  const ms = Math.round(performance.now() - startedAt);
  return { language, message, chat, wanted, got, note, ms, verdict: verdictOf(wanted, got) };
}

function report(results, deadlineMs) {
  for (const r of results.filter(({ verdict }) => verdict !== 'right')) {
    console.log(
      `${r.verdict} | ${r.language} | ${r.message} | ${r.chat} | want ${r.wanted}, got ${r.got} ${r.note}`,
    );
  }
  const count = (verdict) => results.filter((r) => r.verdict === verdict).length;
  const share = (part, all) => `${part}/${all} (${((100 * part) / Math.max(1, all)).toFixed(1)}%)`;
  const talk = results.filter((r) => r.wanted === 'chat');
  const files = results.filter((r) => r.wanted !== 'chat');
  const right = (rows) => rows.filter((r) => r.verdict === 'right').length;
  console.log(`\naccuracy        ${share(count('right'), results.length)}`);
  console.log(`file requests   ${share(right(files), files.length)}`);
  console.log(`ordinary chat   ${share(right(talk), talk.length)}`);
  for (const verdict of ['false file', 'wrong file', 'missed', 'ask', 'refuse', 'unusable']) {
    console.log(`${verdict.padEnd(16)}${count(verdict)}`);
  }
  const late = results.filter((r) => r.ms > deadlineMs).length;
  console.log(`over ${deadlineMs} ms    ${late} (in production these fall to the word rules)`);
}

const { values } = parseArgs({
  options: {
    limit: { type: 'string', default: '100' },
    parallel: { type: 'string', default: '2' },
    'dry-run': { type: 'boolean', default: false },
    export: { type: 'string' },
  },
});
const service = await loadService();
const table = path.join(routing, '__tests__/fixtures/file-request-cases.json');
const cases = pick(JSON.parse(readFileSync(table, 'utf8')), Number(values.limit));
const target = {
  url: (process.env.FILE_CLASSIFIER_URL ?? 'https://ollama.com/api').replace(/\/$/u, ''),
  model: process.env.FILE_CLASSIFIER_MODEL ?? service.intent.TURN_INTENT_PREFERRED_MODEL_IDS[0],
  key: process.env.OLLAMA_API_KEY ?? '',
};

if (values.export !== undefined) {
  writeFileSync(values.export, `${JSON.stringify(cases.map(describeCase), null, 2)}\n`);
  console.log(`${cases.length} cases written. Nothing was sent.`);
} else if (values['dry-run']) {
  const [, message, chat] = cases[0];
  console.log(
    service.buildTurnIntentPrompt(requestOf(service, message, chat), service.limits.maxSources),
  );
  const talk = cases.filter((row) => row[3] === 'chat').length;
  console.log(
    `\n${cases.length} cases, ${talk} ordinary chat, model ${target.model}. Nothing was sent.`,
  );
} else if (target.key === '') {
  console.error('Set OLLAMA_API_KEY, or use --dry-run.');
  process.exitCode = 2;
} else {
  const queue = [...cases];
  const results = [];
  const worker = async () => {
    for (let row = queue.shift(); row !== undefined; row = queue.shift()) {
      results.push(await runCase(service, target, row));
    }
  };
  await Promise.all(Array.from({ length: Number(values.parallel) }, worker));
  report(results, service.intent.TURN_INTENT_DEADLINE_MS);
}
