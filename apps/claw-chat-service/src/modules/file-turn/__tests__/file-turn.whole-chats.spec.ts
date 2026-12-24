// Fifty-two whole chats through the real file turn: only the other services and the models are scripted.
// The other forty-eight run on the running stack: scripts/qa/file-studio/conversations.

import { describe, expect, it } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { type Conversation, CONVERSATIONS, type Expected } from './support/conversations';
import { buildHarness, file, type Harness } from './support/file-turn.harness';

/** One call that makes, fetches or orders something, whichever service it went to. */
type Job = { from: string[]; to: string; ops: object[]; passwords: string[]; words: string };

function jobsOf(chat: Harness, seen: Map<string, number>, outcome: FileTurnOutcome): Job[] {
  const fresh = <T>(name: string, calls: T[]): T[] => {
    const at = seen.get(name) ?? 0;
    seen.set(name, calls.length);
    return calls.slice(at);
  };
  const sameType = (id = ''): string =>
    (chat.stored.get(id)?.filename ?? id).split('.').at(-1) ?? '';
  const jobs: Job[] = [
    ...fresh('transform', chat.transform.mock.calls).flatMap(([body]) =>
      body.outputFormats.map((to) => ({
        from: body.sources.map(({ fileId }) => fileId),
        to: String(to),
        ops: body.ops,
        passwords: Object.values(body.secrets ?? {}),
        words: JSON.stringify(body.texts ?? []),
      })),
    ),
    ...fresh('generate', chat.generate.mock.calls).map(([body]) => ({
      from: body.sourceFileId === undefined ? [] : [body.sourceFileId],
      to: body.format.toLowerCase(),
      ops: [],
      passwords: [],
      words: body.content ?? '',
    })),
    ...fresh('deliver', chat.deliver.mock.calls).map(([body]) => ({
      from: [body.fileId ?? body.url ?? ''],
      to: String(body.format),
      ops: [],
      passwords: [],
      words: '',
    })),
    ...fresh('media', chat.media.mock.calls).map(([{ url, format }]) => ({
      from: [url],
      to: String(format),
      ops: [],
      passwords: [],
      words: '',
    })),
    ...fresh('archive', chat.archiveRun.mock.calls).map(([call]) => {
      const body = call as { fileId: string; format?: string; outputPassword?: string };
      const to = body.format === undefined ? sameType(body.fileId) : body.format.toLowerCase();
      return {
        from: [body.fileId],
        to: to === 'seven_zip' ? '7z' : to,
        ops: [],
        passwords: body.outputPassword === undefined ? [] : [body.outputPassword],
        words: '',
      };
    }),
  ];
  if (outcome.kind === FileTurnOutcomeKind.WORK) {
    const { work, fileIds } = outcome;
    jobs.push({
      from: [
        ...fileIds,
        ...(work.wholeSources ?? []),
        ...(work.sourceFileId === undefined ? [] : [work.sourceFileId]),
      ],
      to: work.convertTo ?? work.format.toLowerCase(),
      ops: work.finish?.ops ?? [],
      passwords: Object.values(work.finish?.secrets ?? {}),
      words: `${work.request}\n${work.instruction ?? ''}`,
    });
  }
  return jobs;
}

/** Everything wrong with one turn, in words. */
function faultsOf(
  want: Expected,
  jobs: Job[],
  outcome: FileTurnOutcome,
  handed: string[][],
): string[] {
  const faults: string[] = [];
  const must = (fine: boolean, words: string): unknown => fine || faults.push(words);
  const said =
    outcome.kind === FileTurnOutcomeKind.REPLY ? outcome.reply.response.content : '(the model)';
  const shown = JSON.stringify(jobs);
  if (want.none === true) {
    must(jobs.length === 0, `made ${shown}`);
  }
  if (want.chat === true) {
    must(outcome.kind === FileTurnOutcomeKind.NONE, 'the platform answered, not the model');
  }
  must(want.says === undefined || want.says.test(said), `the reply lacks ${String(want.says)}`);
  must(want.never?.test(said) !== true, `the reply has ${String(want.never)}`);
  must(want.count === undefined || handed.at(-1)?.length === want.count, `made ${shown}`);
  if (want.made !== undefined) {
    const { to, from = [], ops = [], op, password, has = [], not = [] } = want.made;
    const sources = from.flatMap((name) =>
      name.startsWith('#') ? (handed.at(Number(name.slice(1)) - 1) ?? ['?']) : [name],
    );
    const used = jobs.flatMap((job) => job.from);
    const done = jobs.flatMap((job) => job.ops);
    const words = jobs.map((job) => job.words).join('\n');
    must(jobs.at(-1)?.to === to, `not a ${to}: ${shown}`);
    must(
      sources.every((id) => used.includes(id)),
      `not from ${sources.join(', ')}: ${shown}`,
    );
    must(
      ops.every((type) => done.some((one) => Reflect.get(one, 'type') === type)),
      `lacks ${ops.join(', ')}: ${shown}`,
    );
    must(
      op === undefined ||
        done.some((one) =>
          Object.entries(op).every(([key, value]) => Reflect.get(one, key) === value),
        ),
      `not ${JSON.stringify(op)}: ${shown}`,
    );
    must(
      password === undefined ||
        jobs.some((job) => job.to === to && job.passwords.includes(password)),
      `not locked with ${String(password)}: ${shown}`,
    );
    must(
      has.every((part) => words.includes(part)) && !not.some((part) => words.includes(part)),
      `the words are ${words}`,
    );
  }
  return faults.map((words) => `${words} | ${said.slice(0, 160)}`);
}

async function play({ turns }: Conversation): Promise<string[]> {
  const chat = buildHarness(
    turns.flatMap(({ files = [] }) => files.map((name) => file(name, name))),
  );
  let count = 0;
  const store = (ending: string): string => {
    count += 1;
    const id = `own-${String(count)}.${ending}`;
    chat.stored.set(id, file(id, id));
    return id;
  };
  chat.generate.mockImplementation(async ({ format }) => store(format.toLowerCase()));
  chat.media.mockImplementation(async ({ format }) => ({
    ok: true,
    fileId: store(String(format)),
    format,
    durationSeconds: 20,
    bytes: 5,
    summarySource: null,
  }));
  chat.archiveRun.mockImplementation(async (call) => {
    const { fileId, format } = call as { fileId: string; format?: string };
    const ending = format === undefined ? 'zip' : format.toLowerCase().replace('seven_zip', '7z');
    const id = store(ending);
    return {
      code: 'DELIVERED',
      sourceFilename: fileId,
      fileCount: 2,
      skippedCount: 0,
      skipped: [],
      sourcePasswordIndex: 0,
      sourceLocked: false,
      output: { fileId: id, filename: id, sizeBytes: 10, encrypted: false },
    };
  });
  const seen = new Map<string, number>();
  const handed: string[][] = [];
  const faults: string[] = [];
  for (const [at, { say, read, expect: want, files, metadata }] of turns.entries()) {
    const language = /\p{Script=Arabic}/u.test(say) ? 'ar' : 'en';
    const outcome = await chat.send(say, read === null ? null : { ...read, language }, {
      ...(files === undefined ? {} : { fileIds: files }),
      ...(metadata === undefined ? {} : { metadata }),
    });
    const jobs = jobsOf(chat, seen, outcome);
    handed.push(remember(chat, outcome, store));
    const wrong = faultsOf(want, jobs, outcome, handed);
    faults.push(...wrong.map((words) => `${String(at + 1)} "${say}": ${words}`));
  }
  return faults;
}

/** Stores the answer as the chat does, and says which files it handed over. */
function remember(
  chat: Harness,
  outcome: FileTurnOutcome,
  store: (ending: string) => string,
): string[] {
  if (outcome.kind === FileTurnOutcomeKind.NONE) {
    chat.say(MessageRole.ASSISTANT, 'Got it.');
    return [];
  }
  if (outcome.kind === FileTurnOutcomeKind.WORK) {
    const generationId = store(outcome.work.convertTo ?? outcome.work.format.toLowerCase());
    chat.say(MessageRole.ASSISTANT, 'Written.', { type: 'file_generation', generationId });
    return [generationId];
  }
  const { response, metadata } = outcome.reply;
  const { fileGenerationId } = response;
  const row = chat.rows.at(-1);
  if (fileGenerationId !== undefined && row !== undefined) {
    row.metadata = {
      ...metadata,
      type: 'file_generation',
      generationId: fileGenerationId,
    } as never;
    return [fileGenerationId];
  }
  const delivered: unknown = metadata['deliveredFileIds'];
  return Array.isArray(delivered) ? delivered.map(String) : [];
}

describe('whole chats', () => {
  it.each(CONVERSATIONS)('$id $title', async (conversation) => {
    expect(await play(conversation)).toEqual([]);
  });
});
