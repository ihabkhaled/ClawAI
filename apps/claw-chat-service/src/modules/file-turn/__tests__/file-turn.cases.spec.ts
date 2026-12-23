import {
  FILE_FORMAT_FAMILY,
  FileAction,
  type FileErrorCode,
  FileInputFamily,
  type FileIntent,
  FileMissing,
  type FileOp,
  FileOpType,
  FileQuality,
  FileRefusal,
  type FileSourceHandle,
  findFileCapability,
  resolveFileFormat,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { MessageRole } from '../../../generated/prisma';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { pastedText } from '../utilities/pasted-material.utility';
import {
  buildHarness,
  file,
  type Harness,
  madeNothing,
  reading,
} from './support/file-turn.harness';

/**
 * Every case of tools/file-cases through the real file turn. The planner is scripted: it answers
 * what the case says a good reading is, so what is proven here is everything after the reading:
 * which file is used, who does the work, in which type and language, and that nothing else happens.
 * Whether a live model reads a sentence that way is measured by tools/file-cases/run.mjs.
 */
type Case = {
  id: string;
  lang: string;
  request: string;
  inputKind: 'attachment' | 'none' | 'previous_file' | 'link' | 'pasted_text';
  inputFormats: string[];
  fixture: string | null;
  expectedAction: FileAction;
  outputFormats: string[];
  expectedError: FileErrorCode | null;
};

const TABLES = import.meta.glob<string>('../../../../../../tools/file-cases/cases/*.jsonl', {
  query: '?raw',
  import: 'default',
  eager: true,
});
const cases = Object.values(TABLES)
  .flatMap((table) => table.split('\n'))
  .filter((line) => line.trim() !== '')
  .map((line) => JSON.parse(line) as Case);

const WORK_ACTIONS: ReadonlySet<FileAction> = new Set([
  FileAction.CREATE,
  FileAction.CONVERT,
  FileAction.EDIT,
  FileAction.FETCH,
  FileAction.ARCHIVE,
]);
const OFFICE: ReadonlySet<string> = new Set(['docx', 'xlsx', 'pptx']);

/** The changes a request may name; the script uses the first one the asked file can take. */
const CHANGES: readonly FileOp[] = [
  { type: FileOpType.COMPRESS, quality: FileQuality.MEDIUM },
  { type: FileOpType.PAGES, ranges: [{ from: 1, to: 1 }] },
  { type: FileOpType.TRIM, startSec: 0, endSec: 5 },
  { type: FileOpType.RESIZE, width: 100 },
  { type: FileOpType.SORT, column: 1 },
  { type: FileOpType.SPLIT },
];
const JOIN: FileOp = { type: FileOpType.MERGE };

/** What a case that names no type is about: its area says. */
const AREA_FORMAT: Readonly<Record<string, string>> = {
  archives: 'zip',
  audio: 'wav',
  images: 'jpg',
  links: 'mp4',
  presentations: 'pptx',
  video: 'mp4',
};
const formatsOf = (row: Case): string[] =>
  row.inputFormats.length > 0
    ? row.inputFormats
    : [(row.fixture === 'mixed' ? undefined : AREA_FORMAT[row.id.split(':')[0] ?? '']) ?? 'docx'];

/** Requests about another language, in the languages of the table. */
const TRANSLATES =
  /translat|tradu|übersetz|перевед|ترجم|翻译|翻譯|翻訳|訳し|अनुवाद|çevir.*(?:ingilizce|türkçe)|vertaal|přelož|번역|ترجمه|untertitel auf englisch|हिंदी में/iu;

function changeFor(row: Case): FileOp[] {
  const source = resolveFileFormat(formatsOf(row)[0] ?? '');
  const [asked = 'same'] = row.outputFormats;
  const output = asked === 'same' ? source : resolveFileFormat(asked);
  if (TRANSLATES.test(row.request)) {
    return [{ type: FileOpType.TRANSLATE, targetLanguage: 'en' }];
  }
  if (row.expectedAction !== FileAction.EDIT || source === null || output === null) {
    return [];
  }
  if (OFFICE.has(source) && source === output && row.inputFormats.length < 2) {
    return [];
  }
  const input = Reflect.get(FILE_FORMAT_FAMILY, source) as FileInputFamily;
  const query = { input, source, action: FileAction.EDIT, output };
  const change = [...(row.inputFormats.length > 1 ? [JOIN] : []), ...CHANGES].find(
    (op) => findFileCapability({ ...query, ops: [op.type] }) !== null,
  );
  return change === undefined ? [] : [change];
}

function sourcesOf(row: Case): FileSourceHandle[] {
  const count = Math.max(1, row.inputFormats.length);
  const list = (prefix: 'ATT' | 'FILE'): FileSourceHandle[] =>
    Array.from({ length: count }, (_, index) => `${prefix}${index + 1}` as FileSourceHandle);
  switch (row.inputKind) {
    case 'attachment':
      return list('ATT');
    case 'previous_file':
      return list('FILE');
    case 'link':
      return Array.from(
        { length: Math.max(1, row.request.match(/https?:\/\//gu)?.length ?? 0) },
        (_, index) => `LINK${String(index + 1)}` as FileSourceHandle,
      );
    case 'pasted_text':
      return ['PASTE'];
    default:
      return row.expectedAction === FileAction.CREATE ? [] : ['THREAD'];
  }
}

function readingOf(row: Case): FileIntent {
  const asks = row.expectedAction === FileAction.ASK;
  const refusal = row.expectedError === 'PROTECTED_CONTENT' ? FileRefusal.PROTECTED_CONTENT : null;
  return reading({
    action: row.expectedAction,
    sources: row.expectedAction === FileAction.ANSWER_ONLY ? [] : sourcesOf(row),
    outputFormats: row.outputFormats,
    ops: changeFor(row),
    ambiguity: asks ? { missing: FileMissing.CONTENT, choices: [] } : null,
    refusal: row.expectedAction === FileAction.REFUSE ? (refusal ?? FileRefusal.UNSAFE) : null,
    language: row.lang.split('+')[0] ?? row.lang,
  });
}

/** The helper models of the office and archive steps, answering for either. */
const helperFor = (row: Case): string =>
  JSON.stringify({
    operations: [{ kind: 'replace_text', find: '400', replace: '500' }],
    action: row.expectedAction === FileAction.ANSWER_ONLY ? 'READ' : 'REPACKAGE',
    newPassword: null,
  });

/** Sound, songs and clips made from words: routing gives those to the media lanes. */
const MEDIA_FAMILIES: ReadonlySet<unknown> = new Set([
  FileInputFamily.AUDIO,
  FileInputFamily.VIDEO,
]);
function isGenerated(row: Case): boolean {
  const formats = row.outputFormats.map((name) => resolveFileFormat(name));
  return (
    row.expectedAction === FileAction.CREATE &&
    formats.length > 0 &&
    formats.every(
      (format) => format !== null && MEDIA_FAMILIES.has(Reflect.get(FILE_FORMAT_FAMILY, format)),
    )
  );
}

/** The chat as the case describes it, then the message itself. */
async function play(
  row: Case,
  intent: FileIntent | null,
): Promise<{ harness: Harness; outcome: FileTurnOutcome; ids: string[] }> {
  const formats = formatsOf(row);
  const files = formats.map((format, index) => file(`up-${String(index + 1)}`, `mine.${format}`));
  const ids = files.map((item) => item.fileId);
  const harness = buildHarness(files, {
    planner: intent === null ? null : helperFor(row),
    ...(row.expectedError === null ? {} : { jobError: row.expectedError }),
  });
  if (row.inputKind === 'previous_file') {
    harness.say(MessageRole.USER, 'x', { fileIds: ids });
    harness.say(MessageRole.ASSISTANT, 'x');
  } else if (row.inputKind === 'link' && !/https?:\/\//u.test(row.request)) {
    harness.say(MessageRole.USER, `https://example.com/files/mine.${formats[0] ?? 'bin'}`);
    harness.say(MessageRole.ASSISTANT, 'x');
  } else if (row.expectedAction !== FileAction.CREATE && row.inputKind === 'none') {
    harness.say(MessageRole.ASSISTANT, 'The answer the user wants as a file.');
  }
  // The table keeps the words of a request; what was pasted under them stands here.
  const isBare =
    row.inputKind === 'pasted_text' && pastedText(row.request, row.outputFormats) === '';
  const said = isBare ? `${row.request}\n{"name": "Sara", "age": 30}` : row.request;
  const outcome = await harness.send(said, intent, {
    ...(row.inputKind === 'attachment' ? { fileIds: ids } : {}),
    ...(isGenerated(row) ? { kind: 'VIDEO' as const } : {}),
  });
  return { harness, outcome, ids };
}

/** Everything one turn produced or tried to, by the type it was asked for. A step on the way to a
 * file has no allowance slot of its own, and is no file the user gets. */
function workOf(harness: Harness, outcome: FileTurnOutcome): { by: string; formats: string[] }[] {
  const { transform, generate, deliver, media } = harness;
  return [
    ...transform.mock.calls
      .filter(([job]) => job.reservation.holdId !== null)
      .map(([job]) => ({ by: 'convert', formats: [...job.outputFormats] })),
    ...generate.mock.calls
      .filter(([job]) => job.reservationId !== undefined)
      .map(([job]) => ({ by: 'render', formats: [job.format.toLowerCase()] })),
    ...deliver.mock.calls.map(([job]) => ({ by: 'link', formats: [String(job.format)] })),
    ...media.mock.calls.map(([job]) => ({ by: 'platform', formats: [job.format] })),
    ...(outcome.kind === FileTurnOutcomeKind.WORK
      ? [{ by: 'write', formats: [outcome.work.convertTo ?? outcome.work.format.toLowerCase()] }]
      : []),
  ];
}

const label = (row: Case): string => `${row.id} [${row.lang}] ${row.request.slice(0, 60)}`;
const only = (...actions: FileAction[]): [string, Case][] =>
  cases.filter((row) => actions.includes(row.expectedAction)).map((row) => [label(row), row]);

const speaks = (row: Case): keyof typeof FILE_TURN_REPLIES => {
  const base = (row.lang.split(/[-+]/u)[0] ?? 'en').replace('arz', 'ar');
  return base in FILE_TURN_REPLIES ? (base as keyof typeof FILE_TURN_REPLIES) : 'en';
};

describe('the case table', () => {
  it('is large and multilingual', () => {
    expect(cases.length).toBeGreaterThanOrEqual(300);
    expect(new Set(cases.map((row) => row.lang)).size).toBeGreaterThanOrEqual(30);
  });
});

describe('talk and questions never make a file', () => {
  it.each(only(FileAction.ANSWER_ONLY))('%s', async (_name, row) => {
    const { harness, outcome } = await play(row, readingOf(row));

    expect(outcome.kind).toBe(FileTurnOutcomeKind.NONE);
    expect(madeNothing(harness)).toBe(true);
  });
});

describe('a question is asked once, in words, and nothing is made', () => {
  it.each(only(FileAction.ASK))('%s', async (_name, row) => {
    const { harness, outcome } = await play(row, readingOf(row));

    expect(madeNothing(harness)).toBe(true);
    expect(outcome).toMatchObject({
      kind: FileTurnOutcomeKind.REPLY,
      reply: { metadata: { fileTurn: { pending: { kind: 'QUESTION' } } } },
    });
  });
});

describe('a refusal is said in the language of the request, and nothing is made', () => {
  it.each(only(FileAction.REFUSE))('%s', async (_name, row) => {
    const { harness, outcome } = await play(row, readingOf(row));

    expect(madeNothing(harness)).toBe(true);
    const text = FILE_TURN_REPLIES[speaks(row)];
    expect(outcome).toMatchObject({
      kind: FileTurnOutcomeKind.REPLY,
      reply: {
        response: {
          content: row.expectedError === 'PROTECTED_CONTENT' ? text.protected : text.refused,
        },
      },
    });
  });
});

/**
 * Requests this product answers with an honest "no" or with a question instead of a file: no engine
 * makes the type, or the upload is a type nothing here reads. A new id here is a lost ability.
 */
const NO_FILE = new Set([
  // No engine makes or edits the type: ODP, a drawing from a .drawio file, an STL made bigger.
  'niche:38',
  'presentations:4',
  'presentations:26',
  'presentations:35',
  'presentations:38',
  'visuals:22',
  // Not something this product does: a renamed program as sound, filler files, a lone log.gz.
  'archives:16',
  'audio:47',
  'sandbox:24',
  'ui:35',
  // The table names no type here, so it is asked for.
  'billing:11',
  // A platform link is fetched only after the user says they may copy it.
  'links:8',
  'links:9',
]);

const deliveredIds = (outcome: FileTurnOutcome): unknown =>
  outcome.kind === FileTurnOutcomeKind.REPLY
    ? outcome.reply.metadata['deliveredFileIds']
    : undefined;

describe('a request for a file is carried out in the asked type, from the right source', () => {
  it.each(only(...WORK_ACTIONS))('%s', async (_name, row) => {
    const { harness, outcome, ids } = await play(row, readingOf(row));
    const { transform, archiveRun, deliver } = harness;
    const work = workOf(harness, outcome);
    const makers = work.filter((step) => step.by !== 'link');
    const final = makers.length > 0 ? makers : work;
    const fetched = deliver.mock.calls.map(([job]) => job.url ?? job.fileId);

    if (outcome.kind === FileTurnOutcomeKind.NONE) {
      // Sound and video from words have lanes of their own; an opened archive is read by the model.
      expect(isGenerated(row) || row.outputFormats.length === 0).toBe(true);
      expect(madeNothing(harness)).toBe(true);
      return;
    }
    // Looking into an archive makes nothing.
    if (archiveRun.mock.calls.some(([call]) => Reflect.get(Object(call), 'action') !== 'UNLOCK')) {
      expect(work).toEqual([]);
      expect(outcome).toMatchObject({ reply: { metadata: { archiveResult: {} } } });
      return;
    }
    if (final.length === 0) {
      const same = deliveredIds(outcome);
      // The stored file is handed back only when it already is what was asked for.
      const asked = new Set([...formatsOf(row), 'same']);
      const isSame = same !== undefined && row.outputFormats.every((format) => asked.has(format));
      expect({ id: row.id, told: NO_FILE.has(row.id), same: isSame }).toEqual({
        id: row.id,
        told: !isSame,
        same: isSame,
      });
      return;
    }

    // One maker for each asked type of each source, never two for the same file.
    const most = Math.max(1, row.outputFormats.length) * Math.max(1, ids.length);
    expect(makers.length).toBeLessThanOrEqual(most);
    const wanted = new Set([...row.outputFormats, ...(fetched.length > 0 ? ['original'] : [])]);
    if (row.outputFormats.length > 0 && !wanted.has('same')) {
      expect([...wanted]).toEqual(expect.arrayContaining(final.flatMap((step) => step.formats)));
    }
    const used: string[] = [];
    for (const [job] of transform.mock.calls) {
      const given = job.sources.map((source) => source.fileId);
      expect(given.length > 0 || (job.texts ?? []).length > 0).toBe(true);
      used.push(...given.filter((id) => ids.includes(id)));
      expect(job.reservation.userMessageId).toBe([...harness.rows].reverse().find(isUser)?.id);
      expect(job.locale).toBe(speaks(row));
    }
    if (fetched.length === 0 && used.length > 0) {
      // Every upload is in a job, or the answer names the one that is not.
      const said = outcome.kind === FileTurnOutcomeKind.REPLY ? outcome.reply.response.content : '';
      const left = ids.filter((id) => !used.includes(id));
      const names = left.map((id) => harness.stored.get(id)?.filename ?? id);
      expect(names.filter((name) => !said.includes(name))).toEqual([]);
    }
    if (outcome.kind === FileTurnOutcomeKind.WORK) {
      expect(outcome.work.locale).toBe(speaks(row));
      expect(outcome.fileIds.every((id) => harness.stored.has(id))).toBe(true);
    }
    if (row.expectedError !== null && transform.mock.calls.length > 0) {
      expect(deliveredIds(outcome)).toBeUndefined();
    }
  });
});

/** With no model to ask back, these steps make the type next to the one nobody can write. */
const NEAREST_TYPE = new Set(['archives:13', 'intent:32', 'spreadsheets:28']);

describe('no planner answers at all', () => {
  // Routing sent no reading and every helper model is down. Only the narrow wordings the archive
  // and link steps can read by themselves may still do something.
  it.each(only(FileAction.ANSWER_ONLY, FileAction.ASK, FileAction.REFUSE))(
    'makes nothing: %s',
    async (_name, row) => {
      const { harness, outcome } = await play(row, null);

      if (NEAREST_TYPE.has(row.id)) {
        const { deliver, archiveRun } = harness;
        expect(deliver.mock.calls.length + archiveRun.mock.calls.length).toBe(1);
        expect(outcome.kind).toBe(FileTurnOutcomeKind.REPLY);
        return;
      }
      expect(workOf(harness, outcome)).toEqual([]);
      expect(harness.reserveFeature).not.toHaveBeenCalled();
      expect(deliveredIds(outcome)).toBeUndefined();
    },
  );

  it.each(only(...WORK_ACTIONS))('never makes another type than asked: %s', async (_name, row) => {
    const { harness, outcome } = await play(row, null);

    const made = workOf(harness, outcome).flatMap((step) => step.formats);
    expect([...row.outputFormats, 'same', 'original', ...formatsOf(row)]).toEqual(
      expect.arrayContaining(made),
    );
    expect(outcome.kind).not.toBe(FileTurnOutcomeKind.WORK);
  });
});

const isUser = (message: { role: MessageRole }): boolean => message.role === MessageRole.USER;
