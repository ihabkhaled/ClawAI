import {
  ArchiveResultCode,
  FileAction,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  resolveFileFormat,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { archivedSources } from '../utilities/archived-source.utility';
import { buildHarness, file, type Harness, reading } from './support/file-turn.harness';

// "Take out the csv and make it excel" was refused: no engine opens an archive and converts in one go.

const INSIDE = ['orders.csv', 'todo.txt', 'logo.png'];

function opened(names: readonly string[], code = ArchiveResultCode.UNLOCKED): object {
  return {
    code,
    sourceFilename: 'project.zip',
    fileCount: names.length,
    skippedCount: 0,
    skipped: [],
    sourcePasswordIndex: null,
    sourceLocked: false,
    files: names.map((filename) => ({ fileId: `in-${filename}`, filename })),
  };
}

function send(
  words: string,
  format: string,
  { ops = [], names = INSIDE }: { ops?: FileOp[]; names?: string[] } = {},
): { harness: Harness; outcome: Promise<FileTurnOutcome> } {
  const harness = buildHarness([
    file('up-1', 'project.zip'),
    ...names.map((name) => file(`in-${name}`, name)),
  ]);
  harness.archiveRun.mockResolvedValue(opened(names));
  const intent = reading({
    action: FileAction.CONVERT,
    sources: ['ATT1'],
    outputFormats: [format],
    ops,
  });
  return { harness, outcome: harness.send(words, intent, { fileIds: ['up-1'] }) };
}

function sourcesOf({ transform }: Harness): string[] {
  return transform.mock.calls.flatMap(([request]) =>
    request.sources.flatMap((source) => ('fileId' in source ? [source.fileId ?? ''] : [])),
  );
}

describe('a file that is still inside an archive', () => {
  it.each([
    ['take out the csv and make it excel', 'xlsx', 'in-orders.csv'],
    ['هات الاكسل من orders.csv', 'xlsx', 'in-orders.csv'],
    ['the picture in it, jpg', 'jpg', 'in-logo.png'],
  ])('is taken out and turned: %s', async (words, format, fileId) => {
    const { harness, outcome } = send(words, format);
    expect(await outcome).toMatchObject({ kind: FileTurnOutcomeKind.REPLY });
    expect(sourcesOf(harness)).toStrictEqual([fileId]);
  });

  it('keeps every other wish, and leaves the choice of an entry behind', async () => {
    const resize: FileOp = { type: FileOpType.RESIZE, width: 200 };
    const { harness, outcome } = send('the picture out of the zip as jpg, 200 wide', 'jpg', {
      ops: [{ type: FileOpType.ENTRIES, include: [3] }, resize],
    });
    await outcome;
    expect(harness.transform.mock.calls[0]?.[0]).toMatchObject({ ops: [resize] });
  });

  it('asks which one when the words fit several, and names them', async () => {
    const { harness, outcome } = send('make it pdf', 'pdf', { names: ['a.docx', 'b.csv'] });
    const made = await outcome;
    expect(made.kind === FileTurnOutcomeKind.REPLY ? made.reply.response.content : '').toMatch(
      /a\.docx, b\.csv/u,
    );
    expect(harness.transform).not.toHaveBeenCalled();
  });

  it('turns every one of the named kind', async () => {
    const { harness, outcome } = send('all the csv files as excel', 'xlsx', {
      names: ['a.csv', 'b.csv', 'c.txt'],
    });
    await outcome;
    expect(new Set(sourcesOf(harness))).toStrictEqual(new Set(['in-a.csv', 'in-b.csv']));
  });

  it('asks for the password of a locked archive and goes on with the answer', async () => {
    const { harness, outcome } = send('the csv as excel', 'xlsx');
    harness.archiveRun.mockResolvedValueOnce(opened([], ArchiveResultCode.PASSWORD_REQUIRED));
    expect(await outcome).toMatchObject({ kind: FileTurnOutcomeKind.REPLY });
    expect(harness.transform).not.toHaveBeenCalled();
    await harness.send('nile-2027', null);
    expect(harness.archiveRun.mock.calls.at(-1)?.[0]).toMatchObject({ passwords: ['nile-2027'] });
    expect(sourcesOf(harness)).toStrictEqual(['in-orders.csv']);
    const lock = harness.transform.mock.calls[0]?.[0].ops.find(
      (op) => op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.REMOVE,
    );
    expect(lock).toBeUndefined();
  });

  it('is the named one of several when it is wanted as it is, under the slot of the turn', async () => {
    const { harness, outcome } = send('only final.docx out of the zip', 'docx', {
      names: ['draft.docx', 'final.docx'],
    });
    const { output: _none, ...result } = opened([], ArchiveResultCode.DELIVERED) as {
      output?: object;
    };
    const output = { fileId: 'in-final.docx', filename: 'final.docx', encrypted: false };
    harness.archiveRun.mockResolvedValueOnce(opened(['draft.docx', 'final.docx']));
    harness.archiveRun.mockResolvedValueOnce({ ...result, output });
    expect(await outcome).toMatchObject({
      reply: { metadata: { deliveredFileIds: ['in-final.docx'] } },
    });
    expect(harness.archiveRun.mock.calls.at(-1)?.[0]).toMatchObject({
      action: 'EXTRACT',
      only: ['in-final.docx'],
      reservation: { operationIndex: 0 },
    });
    expect(harness.transform).not.toHaveBeenCalled();
  });

  it('is handed over as it is when nothing else is asked', () => {
    const files = INSIDE.map((filename) => ({ fileId: filename, filename }));
    const turn = {
      intent: reading({ action: FileAction.CONVERT, outputFormats: ['csv'] }),
      request: 'give me the csv',
      sources: [
        { handle: 'ATT1', name: 'project.zip', format: resolveFileFormat('zip'), origin: 'NOW' },
      ],
    } as never;
    expect(archivedSources(turn, [], 12)).toBeNull();
    expect(archivedSources(turn, files, 12)).toStrictEqual({
      kind: 'HAND_OVER',
      fileIds: ['orders.csv'],
    });
  });
});
