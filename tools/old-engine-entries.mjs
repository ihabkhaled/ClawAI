#!/usr/bin/env node
// Every server-side way into the old chat engine (a turn answered by ChatMessagesService and the routed pipeline, not by
// a Runtime V2 run). The coding agent is leaving it (owner, 2026-12-24); the web app is not. The lists below are what the
// code holds today: a new entry, or a listed one that is gone, fails `tools/__tests__/old-engine-entries.test.mjs`.
// Do not add a line to make it pass without saying who calls it. `node tools/old-engine-entries.mjs` prints the list.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '..');
const CHAT = 'apps/claw-chat-service/src/';
const SERVICE = `${CHAT}modules/chat-messages/services/chat-messages.service.ts`;
const CONTROLLER = `${CHAT}modules/chat-messages/controllers/chat-messages.controller.ts`;
const MANAGERS = `${CHAT}modules/chat-messages/managers/`;
/** Not backend code, or (the coding agent) another repository with its own list: tests/unit/legacy-engine-callers. */
const SKIPPED_APPS = new Set(['claw-coding-agent', 'claw-frontend']);
const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  'generated',
  'coverage',
  '__tests__',
  '__fixtures__',
]);

/**
 * `agent`: a released coding-agent client calls it, so its service method must count the use. `web`: only the web app
 * does, so it stays when the agent is gone. `shared`: inside the engine, and also used by web or Runtime V2.
 */
export const ENTRIES = {
  // HTTP: every POST under /chat-messages that starts a turn.
  // createMessage only opens the credit turn; createTurn, its one private step, sends and counts.
  [`route POST chat-messages ${CONTROLLER}`]: { who: 'agent', counted: 'createTurn' },
  [`route POST chat-messages/parallel ${CONTROLLER}`]: {
    who: 'agent',
    counted: 'createParallelMessage',
  },
  [`route POST chat-messages/:id/regenerate ${CONTROLLER}`]: {
    who: 'web',
    counted: 'regenerateMessage',
  },
  [`route POST chat-messages/:id/edit ${CONTROLLER}`]: {
    who: 'web',
    counted: 'editAndRerunMessage',
  },
  [`route POST chat-messages/consensus ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/escalation-chain ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/repair ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/decompose ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/best-of-n ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/cost-ensemble ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/verify ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/role-pack ${CONTROLLER}`]: { who: 'web' },
  [`route POST chat-messages/pipeline ${CONTROLLER}`]: { who: 'web' },
  // The queue: what makes routing answer a message.
  [`publish MESSAGE_CREATED ${SERVICE}#publishRegeneration`]: { who: 'shared' },
  [`publish MESSAGE_CREATED ${SERVICE}#publishRerun`]: { who: 'shared' },
  [`publish MESSAGE_CREATED ${SERVICE}#publishMessageCreated`]: { who: 'shared' },
  [`publish MESSAGE_CREATED ${CHAT}modules/chat-messages/services/runtime-v2-run.service.ts#publish`]:
    { who: 'shared' },
  // Runtime V2 itself: a chat question that makes a file runs the old file lane.
  [`publish MESSAGE_ROUTED ${MANAGERS}surface-file-turn.manager.ts#start`]: { who: 'shared' },
  // The queue's other end, and every caller of the old engine's model call.
  [`consume MESSAGE_ROUTED ${SERVICE}#subscribeToEvents`]: { who: 'shared' },
  [`execute ${SERVICE}#runLlmAndStore`]: { who: 'shared' },
  [`execute ${SERVICE}#continuePromisedSearch`]: { who: 'shared' },
  [`execute ${CHAT}modules/chat-messages/controllers/chat-internal.controller.ts#generate`]: {
    who: 'shared',
  },
  [`execute ${CHAT}modules/chat-messages/controllers/chat-internal.controller.ts#generateStream`]: {
    who: 'shared',
  },
};

/** POSTs under /chat-messages that start no turn on either engine, or start a Runtime V2 run. */
export const NOT_ENTRIES = new Set([
  'chat-messages/runtime/runs',
  'chat-messages/runtime/runs/:runId/results',
  'chat-messages/runtime/runs/:runId/steering',
  'chat-messages/runtime/runs/:runId/cancel',
  'chat-messages/runtime/runs/:runId/tools',
  'chat-messages/stream/:threadId/cancel',
  'chat-messages/:id/context-save',
  'chat-messages/:id/context-save/confirm',
  'chat-messages/:id/context-save/dismiss',
  'chat-messages/:id/save-to-context',
  'chat-messages/thread/:threadId/reply-choice',
  'chat-messages/:id/speech',
  'chat-messages/:id/speech/cancel',
  'chat-messages/:messageId/file-delete',
  // Picture cards of a stored answer (ADR-359): one look by a helper model, no turn.
  'chat-messages/:messageId/pictures',
  'chat-messages/model-access',
]);

/**
 * Callers of the model call that serve both engines or neither: file lane helpers, long input and output, the run loop,
 * the labs' managers. They are reached only through an entry above.
 */
const INTERNAL_EXECUTORS = new Set([
  'consensus-execution.manager.ts',
  'escalation-chain.manager.ts',
  'long-input-reader.manager.ts',
  'long-output.manager.ts',
  'media-final-step.manager.ts',
  'mode-execution-gateway.manager.ts',
  'parallel-execution.manager.ts',
  'runtime-v2-chat-turn.manager.ts',
  'runtime-v2-loop.manager.ts',
  'runtime-v2-input-limit.service.ts',
  'file-helper-model.manager.ts',
  'picture-check.manager.ts',
]);

const METHOD = /^ {2}(?:(?:private|public|protected) )?(?:async )?(\w+)(?:<[^>]*>)?\(/u;

function stripComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gmu, (comment) =>
    comment.replace(/[^\n]/gu, ''),
  );
}

/** The class method a line sits in: the nearest two-space indented signature above it. */
function methodAt(lines, index) {
  for (let line = index; line >= 0; line -= 1) {
    const found = METHOD.exec(lines[line]);
    if (found) return found[1];
  }
  return '(module)';
}

function sources(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : sources(path);
    return /\.ts$/u.test(entry.name) && !/\.(?:spec|test|e2e|d)\.ts$/u.test(entry.name)
      ? [path]
      : [];
  });
}

function routesOf(file, code) {
  const base = /@Controller\(\s*['"`]([^'"`]*)['"`]/u.exec(code)?.[1];
  if (base === undefined || !/^chat-messages(?:\/|$)/u.test(base)) return [];
  return [...code.matchAll(/@Post\(\s*(?:['"`]([^'"`]*)['"`])?\s*\)/gu)].map((found) => {
    const path = found[1] === undefined ? base : `${base}/${found[1]}`;
    return NOT_ENTRIES.has(path) ? undefined : `route POST ${path} ${file}`;
  });
}

const LINE_RULES = [
  [/\.publish(?:Confirmed)?\(\s*EventPattern\.(MESSAGE_CREATED|MESSAGE_ROUTED)\b/u, 'publish'],
  [/\.subscribe\(\s*EventPattern\.(MESSAGE_ROUTED)\b/u, 'consume'],
  [
    /\b(?:chatExecutionManager|execution)\??\.(?:execute|generateOnce|generateOnceStream)\(/u,
    'execute',
  ],
];
/** A backend that posts to the old endpoint over HTTP instead of going through these. */
const HTTP_SEND = /['"`][^'"`\n]*\/chat-messages(?:\/parallel)?['"`]/u;

/** The service's turn methods, called from anywhere but its own controller, whose routes are listed one by one. */
const TURN_CALL =
  /\bchatMessagesService\??\.(create\w*Message|execute\w+|regenerateMessage|editAndRerunMessage)\(/u;

function linesOf(file, code) {
  const lines = code.split('\n');
  const name = file.slice(file.lastIndexOf('/') + 1);
  const rules = file === CONTROLLER ? LINE_RULES : [...LINE_RULES, [TURN_CALL, 'call']];
  return lines.flatMap((line, index) => {
    const joined = `${line}${(lines[index + 1] ?? '').trim()}`;
    return rules.flatMap(([pattern, kind]) => {
      // A call wrapped onto the next line is reported once, on the line it starts.
      const found = pattern.exec(joined);
      if (!found || found.index >= line.length) return [];
      if (kind === 'execute' && INTERNAL_EXECUTORS.has(name)) return [];
      const what = found[1] === undefined ? '' : `${found[1]} `;
      return [`${kind} ${what}${file}#${methodAt(lines, index)}`];
    });
  });
}

export function discover(root = ROOT) {
  const apps = join(root, 'apps');
  const found = readdirSync(apps, { withFileTypes: true })
    .filter(
      (app) =>
        app.isDirectory() && !SKIPPED_APPS.has(app.name) && existsSync(join(apps, app.name, 'src')),
    )
    .flatMap((app) => sources(join(apps, app.name, 'src')))
    .flatMap((path) => {
      const file = relative(root, path).replaceAll('\\', '/');
      const code = stripComments(readFileSync(path, 'utf8'));
      if (!file.startsWith(CHAT)) return HTTP_SEND.test(code) ? [`http ${file}`] : [];
      return [...routesOf(file, code), ...linesOf(file, code)].filter(Boolean);
    });
  return [...new Set(found)].sort();
}

/** The text of one service method, from its signature to the next one. */
function methodBody(source, name) {
  const lines = source.split('\n');
  const start = lines.findIndex((line) => METHOD.exec(line)?.[1] === name);
  if (start < 0) return '';
  const end = lines.findIndex((line, index) => index > start && /^ {2}\}/u.test(line));
  return lines.slice(start, end < 0 ? lines.length : end).join('\n');
}

export function problems(root = ROOT, entries = ENTRIES) {
  const found = discover(root);
  const unlisted = found
    .filter((key) => !(key in entries))
    .map((key) => `new way into the old engine: ${key}`);
  const gone = Object.keys(entries)
    .filter((key) => !found.includes(key))
    .map((key) => `listed but no longer in the code, remove the line: ${key}`);
  const service = join(root, SERVICE);
  const source = existsSync(service) ? stripComments(readFileSync(service, 'utf8')) : '';
  const uncounted = Object.entries(entries)
    .filter(([, entry]) => entry.counted !== undefined)
    .filter(([, entry]) => !methodBody(source, entry.counted).includes('this.noteOldEngineUse('))
    .map(([key, entry]) => `${entry.counted} no longer counts coding-agent use (${key})`);
  return [...unlisted, ...gone, ...uncounted];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const key of discover()) console.log(`${(ENTRIES[key]?.who ?? 'NEW').padEnd(6)} ${key}`);
  const wrong = problems();
  for (const problem of wrong) console.error(problem);
  process.exitCode = wrong.length === 0 ? 0 : 1;
}
