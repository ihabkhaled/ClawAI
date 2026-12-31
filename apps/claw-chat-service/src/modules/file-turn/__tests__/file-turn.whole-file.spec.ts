import { FileErrorCode, FileFormat, type FileOp, FileOpType } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { MAX_FILE_CONTENT_LENGTH } from '../../chat-messages/constants/file-content.constants';
import {
  LONG_OUTPUT_CONTINUE_NOTE,
  LONG_OUTPUT_MAX_ROUNDS,
} from '../../chat-messages/constants/long-input.constants';
import { FileGenerationDispatchManager } from '../../chat-messages/managers/file-generation-dispatch.manager';
import type { AssembledContext } from '../../chat-messages/types/context.types';
import type { FileRenderBody } from '../../chat-messages/types/file-render.types';
import { FILE_ROUTE_REPLIES } from '../constants/file-route-replies.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import type { FileTransformRequest, FileTransformResult } from '../types/file-transform.types';
import type { FileWork } from '../types/file-work.types';
import { OPS } from './support/file-matrix';

/** The real writer lane: a file is handed over whole and finished, or not at all. */
type Answer = { content: string; finishReason?: string };

const WORK: FileWork = {
  format: 'PDF',
  kind: FileGenerationKind.DOCUMENT,
  request: 'write it',
  locale: 'en',
  notes: [],
  operationIndex: 0,
};
const PASSWORD = 'Made-Up-77';
const LOCK: FileOp = OPS[FileOpType.PASSWORD];
const FINISH = { ops: [LOCK], secrets: { SECRET_1: PASSWORD } };

function lane(answers: Answer[], parts: object = {}) {
  const settleFeature = vi.fn(async (..._call: unknown[]) => {});
  const contexts: AssembledContext[] = [];
  const callProvider = vi.fn(
    async (_provider: string, _model: string, context: AssembledContext) => {
      contexts.push(context);
      const answer = (answers.length > 1 ? answers.shift() : answers[0]) as Answer;
      return { provider: 'OLLAMA', model: 'm', latencyMs: 1, usedFallback: false, ...answer };
    },
  );
  const generate = vi.fn(async (_body: FileRenderBody) => 'gen-1');
  let made = 0;
  const run = vi.fn(async (job: FileTransformRequest): Promise<FileTransformResult[]> => {
    made += 1;
    const stored = { fileId: `job-${String(made)}`, mimeType: 'x/y', sizeBytes: 1 };
    return job.outputFormats.map((format) => ({
      format,
      ok: true,
      outputs: [{ ...stored, filename: `f.${format}`, format }],
      lossNotes: [],
      missed: [],
    }));
  });
  const wait = vi.fn(async () => ({
    ok: true as const,
    fileId: 'laid-1',
    filename: 'f.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1,
  }));
  const library = {
    preview: vi.fn(async (_user: string, _target: { fileIds?: string[] }) => ({
      ok: true,
      data: { status: 'NEEDS_CONFIRM', items: [], confirmationToken: 't', expiresInSeconds: 9 },
    })),
    confirm: vi.fn(async () => ({
      ok: true,
      data: { status: 'DELETED', deleted: [], alreadyGone: [], failed: [] },
    })),
  };
  const logger = { log: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
  const reserveFeature = vi.fn(async () => ({
    allowed: true,
    reservationId: 'slot-1',
    existing: null,
  }));
  const manager = new FileGenerationDispatchManager(
    logger as never,
    {
      reserveFeature,
      settleFeature,
      allowedAutomaticModels: async (_userId: string, models: unknown[]) => models,
    } as never,
    { resolve: async () => [{ provider: 'OLLAMA', model: 'm' }] } as never,
    undefined,
    callProvider as never,
    { generate, findByReservation: async () => null } as never,
    undefined,
    { run, finished: async () => null },
    undefined,
    { wait },
    library as never,
  );
  const threadMessages = [
    { id: 'row-1', role: 'USER', content: 'write it as a pdf', metadata: {} },
  ];
  const write = (fileWork?: FileWork) =>
    manager.callFileGenerationService(
      {
        ...{ userId: 'user-1', threadMessages, memories: [], fileContents: [], ...parts },
        ...(fileWork === undefined ? {} : { fileWork }),
      } as never,
      Date.now(),
      false,
    );
  return { write, contexts, generate, run, library, reserveFeature, settleFeature, logger };
}

describe('a file cut by the length limit', () => {
  it.each([
    ['a file turn', WORK],
    ['a request whose words alone made it a file', undefined],
  ])('is written on from where it stopped: %s', async (_name, work) => {
    const { write, contexts, generate } = lane([
      { content: 'The first half ', finishReason: 'length' },
      { content: 'and the second.', finishReason: 'stop' },
    ]);

    await write(work);

    expect(generate.mock.calls.at(0)?.at(0)?.content).toBe('The first half and the second.');
    expect(contexts[1]?.threadMessages.slice(-2)).toMatchObject([
      { role: 'ASSISTANT', content: 'The first half ' },
      { role: 'USER', content: LONG_OUTPUT_CONTINUE_NOTE },
    ]);
  });

  it('that never ends is not made, and its slot goes back', async () => {
    const { write, contexts, generate, settleFeature } = lane([
      { content: 'on and on ', finishReason: 'length' },
    ]);

    const answer = await write(WORK);

    expect(contexts).toHaveLength(LONG_OUTPUT_MAX_ROUNDS + 1);
    expect(generate).not.toHaveBeenCalled();
    expect(answer.content).toBe(FILE_ROUTE_REPLIES.en.tooLong);
    expect(answer.fileGenerationId).toBeUndefined();
    expect(settleFeature.mock.calls).toEqual([
      ['slot-1', 'RELEASE', { reason: 'HANDED_OVER', code: 'TOO_LONG' }],
    ]);
  });
});

describe('a new version of a file that did not reach the writer whole', () => {
  const work = { ...WORK, format: 'DOCX', wholeSources: ['up-1'] };
  const oversized = (text: string): object => ({
    fileContents: [{ id: 'up-1', filename: 'long.docx', extractedText: 'the start' }],
    oversizedFiles: [{ fileId: 'up-1', filename: 'long.docx', text }],
  });

  it('gets the whole text when a writer can take it', async () => {
    const text = 'b'.repeat(MAX_FILE_CONTENT_LENGTH);
    const { write, contexts } = lane([{ content: 'done' }], oversized(text));

    await write(work);

    expect(contexts[0]?.fileContents[0]?.extractedText).toBe(text);
  });

  it('is not made when it is too long, before a slot or a token is spent', async () => {
    const text = 'b'.repeat(MAX_FILE_CONTENT_LENGTH + 1);
    const { write, contexts, reserveFeature } = lane([{ content: 'done' }], oversized(text));

    const answer = await write(work);

    expect(answer.content).toContain('long.docx');
    expect(answer.fileGenerationId).toBeUndefined();
    expect(contexts).toHaveLength(0);
    expect(reserveFeature).not.toHaveBeenCalled();
  });
});

describe('what a program does to a written file', () => {
  it('happens before anyone gets it: the open copy is never the answer', async () => {
    const { write, generate, run, library, logger, contexts } = lane([{ content: 'A contract.' }]);

    const answer = await write({ ...WORK, finish: FINISH });

    expect(generate.mock.calls.at(0)?.at(0)).not.toHaveProperty('reservationId');
    expect(run).toHaveBeenCalledOnce();
    expect(run.mock.calls.at(0)?.at(0)).toMatchObject({
      sources: [{ fileId: 'laid-1' }],
      outputFormats: ['pdf'],
      reservation: { holdId: 'slot-1' },
      ...FINISH,
    });
    expect(answer.fileGenerationId).toBeUndefined();
    expect(answer.fileTurnMetadata).toMatchObject({ deliveredFileIds: ['job-1'] });
    expect(library.preview.mock.calls).toEqual([['user-1', { fileIds: ['laid-1'] }]]);
    // The value goes to the converter and nowhere else.
    const logged = Object.values(logger).map((log) => log.mock.calls);
    expect(JSON.stringify([logged, contexts[0]?.systemPrompt, answer])).not.toContain(PASSWORD);
  });

  it('comes after the file is made from written JSON', async () => {
    const sort: FileOp = OPS[FileOpType.SORT];
    const { write, run } = lane([{ content: '[{"a":1}]' }]);

    const answer = await write({
      ...WORK,
      format: 'JSON',
      convertTo: FileFormat.TSV,
      finish: { ops: [sort] },
    });

    // The counted file carries the number its slot was taken under, so a redelivery can find it.
    expect(run.mock.calls.map(([job]) => job)).toMatchObject([
      { outputFormats: ['tsv'], ops: [], reservation: { holdId: null, operationIndex: 1 } },
      {
        sources: [{ fileId: 'job-1' }],
        ops: [sort],
        reservation: { holdId: 'slot-1', operationIndex: 0 },
      },
    ]);
    expect(answer.fileTurnMetadata).toMatchObject({ deliveredFileIds: ['job-2'] });
  });

  it('that fails leaves no file at all', async () => {
    const { write, run, library, settleFeature } = lane([{ content: 'A contract.' }]);
    run.mockResolvedValueOnce([
      { format: FileFormat.PDF, ok: false, errorCode: FileErrorCode.CONVERSION_FAILED },
    ]);

    const answer = await write({ ...WORK, finish: FINISH });

    expect(answer.fileTurnMetadata).not.toHaveProperty('deliveredFileIds');
    expect(answer.fileGenerationId).toBeUndefined();
    expect(library.preview).toHaveBeenCalledOnce();
    expect(settleFeature).toHaveBeenCalled();
  });
});
