import { FileAction, FileEngineId, FileErrorCode, FileFormat } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { FileGenerationDispatchManager } from '../../chat-messages/managers/file-generation-dispatch.manager';
import type { FileRenderBody } from '../../chat-messages/types/file-render.types';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import type { FileTransformRequest, FileTransformResult } from '../types/file-transform.types';
import type { FileWork } from '../types/file-work.types';
import { missingProjectFiles, readProjectDraft } from '../utilities/project-writing.utility';
import { jsonIn, qrText } from '../utilities/writer-brief.utility';

const DRAFT = '{"title":"Shop","files":[{"path":"index.html"},{"path":"app.js"}]}';
const framed = (path: string): string => `<<<CLAW_FILE ${path}>>>\ncontent\n<<<CLAW_END ${path}>>>`;

function work(parts: Partial<FileWork>): FileWork {
  return {
    format: 'DOCX',
    kind: FileGenerationKind.DOCUMENT,
    request: 'make it',
    locale: 'en',
    notes: [],
    operationIndex: 0,
    ...parts,
  };
}

/** The real writer lane; the model answers with `answers` in turn, the last one again and again. */
function lane(
  answers: string[],
  more: { existing?: 'RESERVED' | 'CONSUMED'; earlier?: string | null } = {},
) {
  const reserveFeature = vi.fn(async (..._call: unknown[]) => ({
    allowed: true,
    reservationId: 'slot-1',
    existing: more.existing ?? null,
  }));
  const settleFeature = vi.fn(async (_id: string | null, _outcome: string) => {});
  const prompts: string[] = [];
  const callProvider = vi.fn(
    async (_provider: string, _model: string, context: { systemPrompt: string }) => {
      prompts.push(context.systemPrompt);
      return {
        content: (answers.length > 1 ? answers.shift() : answers[0]) ?? '',
        provider: 'OLLAMA',
        model: 'm',
        latencyMs: 1,
        usedFallback: false,
      };
    },
  );
  const generate = vi.fn(async (_body: FileRenderBody) => 'gen-1');
  const finished = vi.fn(async (..._call: unknown[]): Promise<FileTransformResult | null> => null);
  const run = vi.fn(async (request: FileTransformRequest): Promise<FileTransformResult[]> =>
    request.outputFormats.map((format) => ({
      format,
      ok: true,
      outputs: [
        { fileId: 'made-1', filename: `made.${format}`, mimeType: 'x/y', sizeBytes: 1, format },
      ],
      lossNotes: [],
      missed: [],
    })),
  );
  const manager = new FileGenerationDispatchManager(
    { log: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } as never,
    {
      reserveFeature,
      settleFeature,
      allowedAutomaticModels: async (_userId: string, models: unknown[]) => models,
    } as never,
    { resolve: vi.fn().mockResolvedValue([{ provider: 'OLLAMA', model: 'm' }]) } as never,
    undefined,
    callProvider as never,
    { generate, findByReservation: async () => more.earlier ?? null } as never,
    undefined,
    { run, finished },
  );
  const write = (fileWork: FileWork) =>
    manager.callFileGenerationService(
      {
        userId: 'user-1',
        threadMessages: [
          { id: 'row-1', role: 'USER', content: 'make it', metadata: { fileRunCounter: 2 } },
        ],
        memories: [],
        fileWork,
      } as never,
      Date.now(),
      false,
    );
  return { write, reserveFeature, settleFeature, callProvider, prompts, generate, run, finished };
}

describe('a written file whose last step a restart interrupted', () => {
  it('is the file that was finished, not a second one', async () => {
    const { write, callProvider, run, finished } = lane(['text'], { existing: 'CONSUMED' });
    finished.mockResolvedValue({
      format: FileFormat.PDF,
      ok: true,
      outputs: [
        {
          fileId: 'locked-1',
          filename: 'a.pdf',
          mimeType: 'x/y',
          sizeBytes: 1,
          format: FileFormat.PDF,
        },
      ],
      lossNotes: [],
      missed: [],
    });

    const answer = await write(work({ format: 'PDF' }));

    expect(callProvider).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(answer.fileTurnMetadata).toMatchObject({ deliveredFileIds: ['locked-1'] });
    expect(finished.mock.calls.at(0)).toEqual([
      'user-1',
      { userMessageId: 'row-1', operationIndex: 0, regenerateCounter: 2 },
    ]);
  });
});

describe('the writer lane of a file turn', () => {
  it('hands a calendar to its renderer as JSON, under the slot of this turn and run', async () => {
    const spec = '{"events":[{"title":"Dentist","start":"2026-12-24"}]}';
    const { write, generate, reserveFeature, settleFeature, prompts } = lane([
      `Here you go:\n\`\`\`json\n${spec}\n\`\`\``,
    ]);

    const answer = await write(
      work({ format: 'ICS', kind: FileGenerationKind.NICHE, contentFormat: 'json' }),
    );

    expect(generate.mock.calls.at(0)?.at(0)).toMatchObject({
      content: spec,
      format: 'ICS',
      kind: 'NICHE',
      contentFormat: 'json',
      reservationId: 'slot-1',
    });
    expect(answer.fileGenerationId).toBe('gen-1');
    expect(prompts[0]).toContain('"events"');
    expect(String(reserveFeature.mock.calls.at(0)?.at(2))).toContain('row-1');
    // The renderer settles the slot once a verified file exists.
    expect(settleFeature).not.toHaveBeenCalled();
  });

  it('asks once more when a program-read answer is not JSON', async () => {
    const { write, callProvider, generate } = lane(['Sure! {"events": [', '{"events":[]}']);

    await write(work({ format: 'ICS', kind: FileGenerationKind.NICHE, contentFormat: 'json' }));

    expect(callProvider).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls.at(0)?.at(0)?.content).toBe('{"events":[]}');
  });

  it('gives up after the second broken answer: no file, and the slot goes back', async () => {
    const { write, callProvider, generate, settleFeature } = lane(['not json at all']);

    const answer = await write(
      work({ format: 'VCF', kind: FileGenerationKind.NICHE, contentFormat: 'json' }),
    );

    expect(callProvider).toHaveBeenCalledTimes(2);
    expect(generate).not.toHaveBeenCalled();
    expect(answer.fileGenerationId).toBeUndefined();
    // The writer declined: nothing broke, so it does not count as a failed file.
    expect(settleFeature.mock.calls).toEqual([
      ['slot-1', 'RELEASE', { reason: 'HANDED_OVER', code: 'NO_CONTENT' }],
    ]);
  });

  it('makes a QR code with the picture engine under the slot taken before the writer', async () => {
    const { write, generate, run, settleFeature } = lane(['{"type":"qr","text":"https://a.test"}']);

    const answer = await write(work({ format: 'PNG', kind: FileGenerationKind.VISUAL }));

    expect(generate).not.toHaveBeenCalled();
    expect(run.mock.calls.at(0)?.at(0)).toMatchObject({
      userId: 'user-1',
      action: FileAction.CREATE,
      engine: FileEngineId.IMAGE,
      texts: [{ format: 'txt', content: 'https://a.test' }],
      outputFormats: ['png'],
      reservation: {
        userMessageId: 'row-1',
        operationIndex: 0,
        regenerateCounter: 2,
        holdId: 'slot-1',
      },
    });
    expect(answer.fileTurnMetadata).toMatchObject({ deliveredFileIds: ['made-1'] });
    // file-service counts that slot. A second one would check the plan after the tokens were spent.
    expect(settleFeature).not.toHaveBeenCalled();
  });

  it('draws any other picture with the renderer, from a stored table when there is one', async () => {
    const { write, generate, run, prompts } = lane(['{"type":"bar","table":{"category":"City"}}']);

    await write(work({ format: 'PNG', kind: FileGenerationKind.VISUAL, sourceFileId: 'csv-1' }));

    expect(run).not.toHaveBeenCalled();
    expect(generate.mock.calls.at(0)?.at(0)).toMatchObject({
      kind: 'VISUAL',
      sourceFileId: 'csv-1',
    });
    expect(prompts[0]).toContain('CSV file is attached');
  });

  it('writes a data file as JSON and has the converter make the asked type', async () => {
    const { write, generate, run } = lane(['[{"name":"Cairo"}]']);

    const answer = await write(work({ format: 'JSON', convertTo: FileFormat.PARQUET }));

    expect(generate).not.toHaveBeenCalled();
    expect(run.mock.calls.at(0)?.at(0)).toMatchObject({
      action: FileAction.CONVERT,
      texts: [{ format: 'json', content: '[{"name":"Cairo"}]' }],
      outputFormats: ['parquet'],
    });
    expect(answer.content).toContain('made.parquet');
  });

  it('says why when the converter could not make it', async () => {
    const { write, run } = lane(['[{"name":"Cairo"}]']);
    run.mockResolvedValue([
      { format: FileFormat.PARQUET, ok: false, errorCode: FileErrorCode.BUSY },
    ]);

    const answer = await write(work({ format: 'JSON', convertTo: FileFormat.PARQUET }));

    expect(answer.content).toBe(FILE_TURN_REPLIES.en.busy);
    expect(answer.fileTurnMetadata).not.toHaveProperty('deliveredFileIds');
  });

  it('asks for the missing files of a project until the plan is whole', async () => {
    const { write, generate, prompts } = lane([
      `${DRAFT}\n${framed('index.html')}\n<<<CLAW_FILE app.js>>>\ncut off he`,
      framed('app.js'),
    ]);

    await write(work({ format: 'ZIP', kind: FileGenerationKind.PROJECT }));

    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toContain('missing: app.js');
    const body = generate.mock.calls.at(0)?.at(0);
    expect(body).toMatchObject({ kind: 'PROJECT', content: DRAFT });
    expect(body?.project?.batches).toHaveLength(2);
  });

  it('stops asking when a round brings nothing new', async () => {
    const { write, callProvider, generate } = lane([`${DRAFT}\n${framed('index.html')}`, 'sorry']);

    await write(work({ format: 'ZIP', kind: FileGenerationKind.PROJECT }));

    expect(callProvider).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenCalledOnce();
  });

  it('lays an answer without a plan out as a ZIP of its code, as before', async () => {
    const { write, generate } = lane(['# Shop\n\n```html\n<p>hi</p>\n```']);

    await write(work({ format: 'ZIP', kind: FileGenerationKind.PROJECT }));

    expect(generate.mock.calls.at(0)?.at(0)).toMatchObject({ kind: 'DOCUMENT', format: 'ZIP' });
  });

  it.each([
    ['its file', 'gen-before', undefined],
    ['an honest word when the file is gone', null, FILE_TURN_REPLIES.ar.notFinished],
  ])('a turn delivered twice writes nothing again and gets %s', async (_name, earlier, said) => {
    const { write, callProvider, generate, settleFeature } = lane(['text'], {
      existing: 'CONSUMED',
      earlier,
    });

    const answer = await write(work({ locale: 'ar' }));

    expect(answer.fileGenerationId).toBe(earlier ?? undefined);
    expect(said ?? answer.content).toBe(answer.content);
    expect(callProvider).not.toHaveBeenCalled();
    expect(generate).not.toHaveBeenCalled();
    expect(settleFeature).not.toHaveBeenCalled();
  });

  it('says the defaults that were taken, in the language of the turn', async () => {
    const { write } = lane(['# Rapport\n\nBonjour.']);

    const answer = await write(work({ format: 'PDF', locale: 'fr', notes: ['NOTE'] }));

    expect(answer.content).toBe(`${FILE_TURN_REPLIES.fr.making.replace('{format}', 'PDF')} NOTE`);
  });
});

describe('what a writer handed over', () => {
  it.each([
    ['a fence', '```json\n{"a":1}\n```', '{"a":1}'],
    ['words around it', 'Here: [1,2] done', '[1,2]'],
    ['a cut value', '{"a":', null],
    ['no value', 'none', null],
  ])('reads the JSON in %s', (_name, answer, value) => {
    expect(jsonIn(answer)).toBe(value);
  });

  it.each([
    ['{"type":"qr","text":"hi"}', 'hi'],
    ['{"type":"qr","text":"  "}', null],
    ['{"type":"bar","text":"hi"}', null],
    ['[1]', null],
  ])('%s holds the QR text %s', (spec, text) => {
    expect(qrText(spec)).toBe(text);
  });

  it('reads a plan and what is still missing from it', () => {
    const draft = readProjectDraft(`Plan:\n${DRAFT}\n${framed('index.html')}`);

    expect(draft?.files).toEqual(['index.html', 'app.js']);
    expect(missingProjectFiles(draft?.files ?? [], [draft?.batch ?? ''])).toEqual(['app.js']);
    expect(readProjectDraft('just words')).toBeNull();
    expect(readProjectDraft('{broken}')).toBeNull();
  });
});
