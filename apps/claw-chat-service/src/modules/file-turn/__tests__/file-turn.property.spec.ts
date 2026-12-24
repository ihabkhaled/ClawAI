import {
  FileAction,
  type FileFormat,
  type FileIntent,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_OP_NAMES } from '../constants/file-op-names.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTransformResult } from '../types/file-transform.types';
import type { FileRef, FileTurnOutcome } from '../types/file-turn.types';
import { FORMATS, opSets, sourceSets } from './support/file-matrix';
import { buildHarness, file, type Harness, reading } from './support/file-turn.harness';

/**
 * The same promise as the matrix of ways, kept by the whole turn: what is asked reaches a job, the
 * writer's order or the answer. Only the other services and the models are scripted.
 */
const PASSWORD = 'Made-Up-77';
const EVERY = Number(process.env['FILE_PROPERTY_EVERY'] ?? 997);
const ACTIONS = [FileAction.CREATE, FileAction.CONVERT, FileAction.EDIT, FileAction.ARCHIVE];

type Asked = { action: FileAction; format: FileFormat; ops: FileOp[]; sources: FileRef[] };

const labelOf = ({ action, format, ops, sources }: Asked): string =>
  `${action} ${sources.map((ref) => ref.name).join('+')} -> ${format} [${ops.map(({ type }) => type).join()}]`;

function samples(): Asked[] {
  const picked: Asked[] = [];
  let turn = 0;
  for (const action of ACTIONS) {
    for (const sources of sourceSets()) {
      for (const format of FORMATS) {
        for (const ops of opSets()) {
          turn += 1;
          if (turn % EVERY === 0) {
            picked.push({ action, format, ops, sources });
          }
        }
      }
    }
  }
  return picked;
}

async function play(asked: Asked): Promise<{ harness: Harness; outcome: FileTurnOutcome }> {
  const { action, format, ops, sources } = asked;
  const stored = sources.filter((ref) => ref.fileId !== undefined);
  const harness = buildHarness(
    stored.map((ref) => file(ref.fileId ?? '', ref.name)),
    { planner: '{"operations":[{"kind":"replace_text","find":"400","replace":"500"}]}' },
  );
  const [first] = sources;
  if (first?.handle === 'THREAD') {
    harness.say('ASSISTANT', first.text ?? '');
  }
  const intent: FileIntent = reading({
    ...{ action, ops, outputFormats: [format] },
    sources: sources.map((ref) => ref.handle),
  });
  const lock = ops.some((op) => op.type === FileOpType.PASSWORD);
  const words = [
    lock ? `lock it with the password: ${PASSWORD}` : 'do it',
    ...(first?.handle === 'PASTE' ? ['', first.text ?? ''] : []),
  ].join('\n');
  const fileIds = stored.map((ref) => ref.fileId ?? '');
  const outcome = await harness.send(words, intent, {
    kind: 'FILE',
    ...(fileIds.length === 0 ? {} : { fileIds }),
  });
  return { harness, outcome };
}

const answerOf = (outcome: FileTurnOutcome): string =>
  outcome.kind === FileTurnOutcomeKind.REPLY ? outcome.reply.response.content : '';

function deliveredOf(outcome: FileTurnOutcome): string[] {
  const ids: unknown =
    outcome.kind === FileTurnOutcomeKind.REPLY
      ? outcome.reply.metadata['deliveredFileIds']
      : undefined;
  return Array.isArray(ids) ? ids.map(String) : [];
}

const isMade = (outcome: FileTurnOutcome): boolean =>
  outcome.kind === FileTurnOutcomeKind.WORK ||
  deliveredOf(outcome).length > 0 ||
  (outcome.kind === FileTurnOutcomeKind.REPLY &&
    outcome.reply.response.fileGenerationId !== undefined);

/** Everything done on the way, as one text the operations are looked up in. */
function doneOf(harness: Harness, outcome: FileTurnOutcome): string {
  const jobs = harness.transform.mock.calls.map(([job]) => job.ops);
  const renders = harness.generate.mock.calls.map(([body]) =>
    body.targetLanguage === undefined ? [] : [{ type: FileOpType.TRANSLATE }],
  );
  const work = outcome.kind === FileTurnOutcomeKind.WORK ? outcome.work : undefined;
  const written = work?.instruction ?? '';
  const translated = written.startsWith('Translate') ? [{ type: FileOpType.TRANSLATE }] : [];
  return [JSON.stringify([jobs, renders, work?.finish?.ops ?? [], translated]), written].join('\n');
}

async function faultsOf(asked: Asked): Promise<string[]> {
  const { harness, outcome } = await play(asked);
  const { transform, generate, deliver, library } = harness;
  const said = answerOf(outcome);
  if (!isMade(outcome)) {
    // Nothing is claimed; the reason is in words, and no slot stays taken.
    const isSilent = said.trim() === '' && outcome.kind !== FileTurnOutcomeKind.NONE;
    const held = harness.reserveFeature.mock.calls.length;
    const isKept = held > harness.settleFeature.mock.calls.length;
    return [...(isSilent ? ['no word'] : []), ...(isKept ? ['a slot is kept'] : [])];
  }
  const done = doneOf(harness, outcome);
  const laidOut = generate.mock.calls.length + deliver.mock.calls.length > 0;
  const freshly = laidOut || outcome.kind === FileTurnOutcomeKind.WORK;
  const lostOps = asked.ops.filter(
    (op) =>
      !done.includes(`"type":"${op.type}"`) &&
      !said.includes(FILE_OP_NAMES.en[op.type]) &&
      !(op.type === FileOpType.METADATA && freshly) &&
      // Several words in one file are one text by then.
      !(op.type === FileOpType.MERGE && freshly && generate.mock.calls.length === 1),
  );
  const read = new Set<unknown>([
    ...transform.mock.calls.flatMap(([job]) => job.sources.map((source) => source.fileId)),
    ...generate.mock.calls.map(([body]) => body.sourceFileId),
    ...deliver.mock.calls.map(([job]) => job.fileId),
    ...deliveredOf(outcome),
    ...(outcome.kind === FileTurnOutcomeKind.WORK ? outcome.fileIds : []),
  ]);
  // A table with one value replaced goes on as its whole new text, under the source's name.
  const changed = transform.mock.calls.flatMap(([job]) =>
    (job.texts ?? []).flatMap(({ name, content }) => (content.includes('500') ? [name] : [])),
  );
  const notes = outcome.kind === FileTurnOutcomeKind.WORK ? outcome.work.notes.join(' ') : said;
  const lost = asked.sources.filter(
    (ref) =>
      ref.fileId !== undefined &&
      !read.has(ref.fileId) &&
      !changed.includes(ref.name) &&
      !notes.includes(ref.name),
  );
  const delivered = deliveredOf(outcome);
  const removed = (
    library.preview.mock.calls as unknown as [string, { fileIds: string[] }][]
  ).flatMap(([, { fileIds }]) => fileIds);
  const faults = [
    ...lostOps.map((op) => `operation ${op.type}`),
    ...lost.map((ref) => `source ${ref.name}`),
    ...(delivered.some((id) => removed.includes(id)) ? ['a delivered file was removed'] : []),
    ...(removed.some((id) => asked.sources.some((ref) => ref.fileId === id))
      ? ["the user's own file was removed"]
      : []),
  ];
  if (asked.ops.some((op) => op.type === FileOpType.PASSWORD)) {
    faults.push(...lockFaults(harness, outcome));
  }
  return faults;
}

/** Every file handed over comes out of a job that locked it, with the password it was told. */
function lockFaults(harness: Harness, outcome: FileTurnOutcome): string[] {
  if (outcome.kind === FileTurnOutcomeKind.WORK) {
    const { finish, instruction = '', request } = outcome.work;
    const locks = finish?.secrets?.['SECRET_1'] === PASSWORD;
    const leaks = `${instruction}${request}`.includes(PASSWORD);
    return [...(locks ? [] : ['written without a lock']), ...(leaks ? ['password shown'] : [])];
  }
  const locked = harness.transform.mock.calls.flatMap(([job], index) => {
    const made: FileTransformResult[] | undefined =
      harness.transform.mock.settledResults[index]?.value;
    const locks =
      job.secrets?.['SECRET_1'] === PASSWORD &&
      job.ops.some((op) => op.type === FileOpType.PASSWORD);
    return locks && made !== undefined
      ? made.flatMap((result) => (result.ok ? result.outputs.map(({ fileId }) => fileId) : []))
      : [];
  });
  const open = deliveredOf(outcome).filter((id) => !locked.includes(id));
  const card =
    outcome.kind === FileTurnOutcomeKind.REPLY && outcome.reply.response.fileGenerationId;
  return open.length > 0 || card ? ['handed over without its lock'] : [];
}

describe('a whole turn carries out what was asked, or says what it does not', () => {
  it('for every action, source, type, operation and number of files', async () => {
    const asked = samples();
    const faults: Record<string, string> = {};
    let made = 0;
    for (const one of asked) {
      const label = labelOf(one);
      const found = await faultsOf(one).catch((error: unknown) => [`threw ${String(error)}`]);
      made += found.length === 0 ? 1 : 0;
      for (const fault of found) {
        faults[fault] ??= label;
      }
    }

    expect(asked.length).toBeGreaterThan(3_000);
    expect(faults).toEqual({});
    expect(made).toBe(asked.length);
  }, 600_000);
});
