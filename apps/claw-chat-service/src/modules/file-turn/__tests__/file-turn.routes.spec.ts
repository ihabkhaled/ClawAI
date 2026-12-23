import {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  type FileIntent,
  type FileOp,
  FileOpType,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { MAX_FILE_CONTENT_LENGTH } from '../../chat-messages/constants/file-content.constants';
import { FILE_ROUTE_REPLIES } from '../constants/file-route-replies.constants';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTransformRequest, FileTransformResult } from '../types/file-transform.types';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { OPS } from './support/file-matrix';
import {
  after,
  buildHarness,
  file,
  type Harness,
  type HarnessOptions,
  jobOf,
  reading,
  replyOf,
  WRITER,
} from './support/file-turn.harness';

const LOCK = OPS[FileOpType.PASSWORD];
const PASSWORD = 'Made-Up-77';
const LOCK_IT = `and lock it with the password: ${PASSWORD}`;

const CHANGE = '{"operations":[{"kind":"replace_text","find":"400","replace":"500"}]}';

const textOf = (outcome: FileTurnOutcome): string => replyOf(outcome).response.content;
const jobsOf = ({ transform }: Harness): FileTransformRequest[] =>
  transform.mock.calls.map(([job]) => job);
/** The first words of a reply, up to the first value filled into it. */
const startOf = (template: string): string => template.split('{')[0] ?? template;

/** Files attached to the message itself. */
async function attached(
  names: string[],
  words: string,
  intent: Partial<FileIntent>,
  options: HarnessOptions = {},
): Promise<{ harness: Harness; outcome: FileTurnOutcome }> {
  const files = names.map((name, index) => file(`up-${String(index + 1)}`, name));
  const harness = buildHarness(files, options);
  const sources = names.map((_, index) => `ATT${String(index + 1)}`) as FileIntent['sources'];
  const outcome = await harness.send(words, reading({ sources, ...intent }), {
    fileIds: files.map(({ fileId }) => fileId),
  });
  return { harness, outcome };
}

describe('a password is on the file that is handed over, or there is no file', () => {
  it('converts a picture first and locks the PDF', async () => {
    const { harness, outcome } = await attached(['deal.jpg'], `as pdf ${LOCK_IT}`, {
      action: FileAction.CONVERT,
      outputFormats: ['pdf'],
      ops: [LOCK],
    });

    const [convert, lock] = jobsOf(harness);
    expect(convert).toMatchObject({
      outputFormats: ['pdf'],
      ops: [],
      reservation: { holdId: null },
    });
    expect(convert).not.toHaveProperty('secrets');
    expect(lock).toMatchObject({
      sources: [{ fileId: 'made-1' }],
      ops: [LOCK],
      secrets: { SECRET_1: PASSWORD },
      reservation: { holdId: 'slot-1' },
    });
    // One file for the user, one slot; the open copy is removed again.
    expect(replyOf(outcome).metadata['deliveredFileIds']).toEqual(['made-2']);
    expect(harness.reserveFeature).toHaveBeenCalledOnce();
    expect(harness.library.preview.mock.calls).toEqual([['user-1', { fileIds: ['made-1'] }]]);
  });

  it('locks the last answer laid out as a PDF', async () => {
    const harness = buildHarness();
    harness.say('ASSISTANT', 'The plan for the summer.');

    const outcome = await harness.send(
      `make that a pdf ${LOCK_IT}`,
      reading({
        action: FileAction.CONVERT,
        sources: ['THREAD'],
        outputFormats: ['pdf'],
        ops: [LOCK],
      }),
    );

    const laidOut = harness.generate.mock.calls.at(0)?.at(0);
    expect(laidOut).toMatchObject({ format: 'PDF' });
    expect(laidOut).not.toHaveProperty('reservationId');
    expect(jobOf(harness)).toMatchObject({ ops: [LOCK], secrets: { SECRET_1: PASSWORD } });
    expect(replyOf(outcome).response.fileGenerationId).toBeUndefined();
    expect(replyOf(outcome).metadata['deliveredFileIds']).toEqual(['made-2']);
  });

  it('gives the lock to the step after the writer, never to the writer', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      `write a contract pdf ${LOCK_IT}`,
      reading({ outputFormats: ['pdf'], ops: [LOCK] }),
    );

    expect(outcome).toMatchObject({
      kind: FileTurnOutcomeKind.WORK,
      work: { finish: { ops: [LOCK], secrets: { SECRET_1: PASSWORD } } },
    });
    const work = outcome.kind === FileTurnOutcomeKind.WORK ? outcome.work : null;
    expect(`${work?.instruction ?? ''} ${work?.request ?? ''}`).not.toContain(PASSWORD);
  });

  it('says no to a Word file with a password and names the types that can have one', async () => {
    const { harness, outcome } = await attached(['deal.docx'], `lock it ${LOCK_IT}`, {
      action: FileAction.EDIT,
      ops: [LOCK],
    });

    expect(harness.transform).not.toHaveBeenCalled();
    expect(harness.reserveFeature).not.toHaveBeenCalled();
    expect(textOf(outcome)).toContain(startOf(FILE_ROUTE_REPLIES.en.cannotDo));
    expect(textOf(outcome)).toContain('PDF, ZIP');
    expect(textOf(outcome)).not.toContain(PASSWORD);
    expect(replyOf(outcome).metadata).toMatchObject({
      fileTurn: { pending: { kind: 'QUESTION', refs: [{ fileId: 'up-1' }] } },
    });
  });

  it('goes on from the type alone, and the PDF has the lock', async () => {
    const harness = after('deal.docx');
    await harness.send(
      `lock it ${LOCK_IT}`,
      reading({ action: FileAction.EDIT, sources: ['FILE1'], ops: [LOCK] }),
    );

    const asked = await harness.send(
      'pdf',
      reading({ action: FileAction.CONVERT, outputFormats: ['pdf'] }),
    );

    expect(JSON.stringify(harness.rows.map((row) => row.metadata))).not.toContain(PASSWORD);
    expect(jobsOf(harness).at(-1)).toMatchObject({
      outputFormats: ['pdf'],
      ops: [LOCK],
      secrets: { SECRET_1: PASSWORD },
    });
    expect(replyOf(asked).metadata['deliveredFileIds']).toHaveLength(1);
  });

  it('removes the open copy and hands over nothing when the lock fails', async () => {
    const output = { ...file('made-1', 'deal.pdf'), format: FileFormat.PDF };
    const { harness, outcome } = await attached(
      ['deal.jpg'],
      `as pdf ${LOCK_IT}`,
      { action: FileAction.CONVERT, outputFormats: ['pdf'], ops: [LOCK] },
      {
        jobs: [
          [{ format: FileFormat.PDF, ok: true, outputs: [output], lossNotes: [], missed: [] }],
          [{ format: FileFormat.PDF, ok: false, errorCode: FileErrorCode.CONVERSION_FAILED }],
        ],
      },
    );

    expect(replyOf(outcome).metadata).not.toHaveProperty('deliveredFileIds');
    expect(harness.library.preview.mock.calls).toEqual([['user-1', { fileIds: ['made-1'] }]]);
  });
});

describe('new content is written, not converted', () => {
  it.each([
    ['report.docx', 'pdf'],
    ['numbers.xlsx', 'pdf'],
    ['report.pdf', 'docx'],
  ])('a summary of %s as %s goes to the writer', async (name, format) => {
    const { harness, outcome } = await attached([name], 'a summary', {
      action: FileAction.CREATE,
      outputFormats: [format],
    });

    expect(harness.transform).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ kind: FileTurnOutcomeKind.WORK, fileIds: ['up-1'] });
  });

  it('one summary of two PDFs is not the two PDFs behind each other', async () => {
    const { harness, outcome } = await attached(['a.pdf', 'b.pdf'], 'one summary', {
      action: FileAction.CREATE,
      outputFormats: ['pdf'],
    });

    expect(harness.transform).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ kind: FileTurnOutcomeKind.WORK, fileIds: ['up-1', 'up-2'] });
  });

  it('one photo to move is left to the video models, not made a still clip', async () => {
    const harness = buildHarness([file('up-1', 'dog.jpg')]);

    const outcome = await harness.send(
      'make it move',
      reading({ action: FileAction.CREATE, sources: ['ATT1'], outputFormats: ['mp4'] }),
      { fileIds: ['up-1'], kind: 'VIDEO' },
    );

    expect(outcome.kind).toBe(FileTurnOutcomeKind.NONE);
    expect(harness.transform).not.toHaveBeenCalled();
  });

  it('shows a file name to the writer as it is, whatever is in it', async () => {
    const name = "cost $& $' `x`.pdf";
    const { outcome } = await attached([name], 'a summary', {
      action: FileAction.CREATE,
      outputFormats: ['pdf'],
    });

    const work = outcome.kind === FileTurnOutcomeKind.WORK ? outcome.work : null;
    expect(work?.instruction).toContain(JSON.stringify(name));
    expect(work?.instruction).not.toContain('{NAMES}');
  });
});

describe('every operation is carried out on the way to another type', () => {
  it('takes the pages out of the PDF before its text goes anywhere else', async () => {
    const pages: FileOp = OPS[FileOpType.PAGES];
    const { harness, outcome } = await attached(['book.pdf'], 'pages 1-2 as epub', {
      action: FileAction.CONVERT,
      outputFormats: ['epub'],
      ops: [pages],
    });

    expect(jobOf(harness)).toMatchObject({ sources: [{ fileId: 'up-1' }], ops: [pages] });
    expect(harness.deliver.mock.calls.at(0)?.at(0)).toMatchObject({ fileId: 'made-1' });
    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({ format: 'EPUB' });
    expect(replyOf(outcome).response.fileGenerationId).toBe('generation-1');
  });

  it.each([FileAction.CREATE, FileAction.CONVERT, FileAction.EDIT])(
    'joins a PDF and a photo when the model calls it %s',
    async (action) => {
      const { harness } = await attached(['report.pdf', 'photo.png'], 'merge these', {
        action,
        outputFormats: ['pdf'],
        ops: [OPS[FileOpType.MERGE]],
      });
      const jobs = jobsOf(harness);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]).toMatchObject({
        sources: [{ fileId: 'up-1' }, { fileId: 'up-2' }],
        outputFormats: ['pdf'],
        ops: [OPS[FileOpType.MERGE]],
      });
    },
  );

  it('joins files of different types into one', async () => {
    const { harness, outcome } = await attached(['a.docx', 'b.pdf', 'c.png'], 'one pdf', {
      action: FileAction.CONVERT,
      outputFormats: ['pdf'],
      ops: [OPS[FileOpType.MERGE]],
    });

    const last = jobsOf(harness).at(-1);
    expect(last?.sources).toHaveLength(3);
    expect(last?.ops).toEqual([OPS[FileOpType.MERGE]]);
    expect(replyOf(outcome).metadata['deliveredFileIds']).toHaveLength(1);
  });
});

describe('several files are all used, or the rest is named', () => {
  it('converts each and names the one it cannot', async () => {
    const { harness, outcome } = await attached(['a.jpg', 'song.mp3', 'b.png'], 'all to pdf', {
      action: FileAction.CONVERT,
      outputFormats: ['pdf'],
    });

    const used = jobsOf(harness).flatMap((job) => job.sources.map(({ fileId }) => fileId));
    expect([...used].sort()).toEqual(['up-1', 'up-3']);
    expect(replyOf(outcome).metadata['deliveredFileIds']).toHaveLength(2);
    expect(textOf(outcome)).toContain('song.mp3');
  });

  it('lays out the text of each, not only of the first', async () => {
    const { harness, outcome } = await attached(['a.pdf', 'b.pdf'], 'both as epub', {
      action: FileAction.CONVERT,
      outputFormats: ['epub'],
    });

    expect(harness.deliver.mock.calls.map(([job]) => job.fileId)).toEqual(['up-1', 'up-2']);
    expect(harness.generate).toHaveBeenCalledTimes(2);
    expect(replyOf(outcome).metadata['deliveredFileIds']).toHaveLength(2);
  });

  it('writes the first and names the others', async () => {
    const { outcome } = await attached(['a.md', 'b.md'], 'fix the spelling', {
      action: FileAction.EDIT,
    });

    expect(outcome).toMatchObject({ kind: FileTurnOutcomeKind.WORK, fileIds: ['up-1'] });
    const work = outcome.kind === FileTurnOutcomeKind.WORK ? outcome.work : null;
    expect(work?.notes.join(' ')).toContain('b.md');
  });

  it('names an input the converter could not read', async () => {
    const output = { ...file('made-1', 'all.zip'), format: FileFormat.ZIP };
    const missed = [{ name: 'b.docx', errorCode: FileErrorCode.SOURCE_CORRUPT }];
    const { outcome } = await attached(
      ['a.docx', 'b.docx'],
      'zip them',
      { action: FileAction.CONVERT, outputFormats: ['zip'] },
      { jobs: [[{ format: FileFormat.ZIP, ok: true, outputs: [output], lossNotes: [], missed }]] },
    );

    expect(textOf(outcome)).toContain('b.docx');
  });
});

describe('a photo whose numbers may be misread', () => {
  const doubtful = { count: 14, places: ['B2', 'C5'] };
  const made = (format: FileFormat, isRead = true): FileTransformResult => ({
    ...{ format, ok: true, lossNotes: [], missed: [] },
    ...(isRead && { info: { ocr: { numbersToCheck: doubtful } } }),
    outputs: [{ ...file('made-1', `table.${format}`), format }],
  });

  it('says how many there are and where, in the language of the chat', async () => {
    const { outcome } = await attached(
      ['table.jpg'],
      'حولها إلى csv',
      { action: FileAction.CONVERT, outputFormats: ['csv'], language: 'ar' },
      { jobs: [[made(FileFormat.CSV)]] },
    );

    expect(textOf(outcome)).toContain('أرقام قد تكون قُرئت خطأً: 14.');
    expect(textOf(outcome)).toMatch(/B2.+C5.+…/u);
  });

  it('still says it when the reading was only a step on the way, in the reply and on the card', async () => {
    const { outcome } = await attached(
      ['table.jpg'],
      `as pdf ${LOCK_IT}`,
      { action: FileAction.CONVERT, outputFormats: ['pdf'], ops: [LOCK] },
      {
        jobs: [[made(FileFormat.PDF)], [made(FileFormat.PDF, false)]],
      },
    );

    expect(textOf(outcome)).toContain('may be misread: 14');
  });

  it('says the doubtful cells once: in the reply text, not again on the card', async () => {
    const { outcome } = await attached(
      ['table.jpg'],
      'as csv',
      { action: FileAction.CONVERT, outputFormats: ['csv'] },
      { jobs: [[made(FileFormat.CSV)]] },
    );

    const stored = JSON.stringify(replyOf(outcome).metadata['fileTransform']);
    expect(textOf(outcome)).toContain('may be misread: 14');
    expect(stored).toContain('table.csv');
    expect(stored).not.toContain('numbersToCheck');
  });
});

describe('a clip with a track the converter did not open', () => {
  const made = (notes: string[]): FileTransformResult => ({
    ...{ format: FileFormat.MP4, ok: true, lossNotes: [], missed: [] },
    info: { notes },
    outputs: [{ ...file('made-1', 'clip.mp4'), format: FileFormat.MP4 }],
  });
  const ask = { action: FileAction.CONVERT, outputFormats: ['mp4'] };

  it('says that a track was left out, in the language of the chat', async () => {
    const english = await attached(['clip.mkv'], 'as mp4', ask, {
      jobs: [[made(['trackLeftOut'])]],
    });
    expect(textOf(english.outcome)).toContain('could not be read and was left out');
    const arabic = await attached(
      ['clip.mkv'],
      'حولها إلى mp4',
      { ...ask, language: 'ar' },
      { jobs: [[made(['trackLeftOut'])]] },
    );
    expect(textOf(arabic.outcome)).toContain('تعذّرت قراءة مسار');
  });

  it('says the sound could not be read when the picture was kept without it', async () => {
    const { outcome } = await attached(['clip.mkv'], 'as mp4', ask, {
      jobs: [[made(['soundUnreadable'])]],
    });
    expect(textOf(outcome)).toContain('sound could not be read');
  });

  it('ignores a note code it does not know and says nothing extra', async () => {
    const { outcome } = await attached(['clip.mkv'], 'as mp4', ask, {
      jobs: [[made(['somethingNew'])]],
    });
    expect(textOf(outcome)).not.toContain('left out');
    expect(textOf(outcome)).not.toContain('somethingNew');
  });
});

describe('a translation is made by a model that exists', () => {
  const french = { action: FileAction.EDIT, ops: [OPS[FileOpType.TRANSLATE]] };

  it('sends the writer the admin put first', async () => {
    const { harness } = await attached(['deal.docx'], 'in french', french);

    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({
      kind: 'TRANSLATION',
      targetLanguage: 'fr',
      provider: WRITER.provider,
      model: WRITER.model,
    });
  });

  it('refuses before it takes a slot when there is none', async () => {
    const { harness, outcome } = await attached(['deal.docx'], 'in french', french, {
      writer: null,
    });

    expect(harness.reserveFeature).not.toHaveBeenCalled();
    expect(harness.generate).not.toHaveBeenCalled();
    expect(textOf(outcome).trim()).not.toBe('');
  });

  it('translates the first of two and names the second', async () => {
    const { harness, outcome } = await attached(['a.docx', 'b.docx'], 'both in french', french);

    expect(harness.generate).toHaveBeenCalledOnce();
    expect(textOf(outcome)).toContain('b.docx');
  });

  it('translates a table as a workbook, cell by cell', async () => {
    const { harness, outcome } = await attached(['prices.csv'], 'in french', french);

    const [toBook, back] = jobsOf(harness);
    expect(toBook).toMatchObject({ outputFormats: ['xlsx'], sources: [{ fileId: 'up-1' }] });
    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({ kind: 'TRANSLATION' });
    expect(back).toMatchObject({ outputFormats: ['csv'] });
    expect(replyOf(outcome).metadata['deliveredFileIds']).toHaveLength(1);
  });
});

describe('jobs of one turn never share a number', () => {
  it('a job after a second try with OCR gets a number of its own', async () => {
    const scan = (format: FileFormat): FileTransformResult => ({
      format,
      ok: false,
      errorCode: FileErrorCode.CONVERSION_FAILED,
      errorParams: { reason: 'no_text_layer' },
    });
    const read = (format: FileFormat, id: string): FileTransformResult => ({
      format,
      ok: true,
      outputs: [{ ...file(id, `scan.${format}`), format }],
      lossNotes: [],
      missed: [],
    });
    const { harness } = await attached(
      ['scan.pdf'],
      'word, text and epub',
      { action: FileAction.CONVERT, outputFormats: ['docx', 'txt', 'epub'] },
      {
        jobs: [
          [scan(FileFormat.DOCX), scan(FileFormat.TXT)],
          [read(FileFormat.DOCX, 'ocr-1'), read(FileFormat.TXT, 'ocr-2')],
        ],
      },
    );

    const [first, second] = jobsOf(harness);
    expect(first).toMatchObject({
      outputFormats: ['docx', 'txt'],
      reservation: { operationIndex: 0 },
    });
    expect(second).toMatchObject({
      engine: FileEngineId.OCR,
      reservation: { operationIndex: 2 },
    });
    // The book of the same turn: numbers 0 to 3 are taken.
    const [, , key] = harness.reserveFeature.mock.calls.at(0) ?? [];
    expect(String(key)).toMatch(/\b4\b/u);
  });
});

describe('a table is changed by a program', () => {
  const change = { action: FileAction.EDIT };

  it.each(['csv', 'json', 'tsv', 'yaml', 'xml'])('replaces one value of a %s', async (format) => {
    const { harness, outcome } = await attached([`t.${format}`], 'change 400 to 500', change, {
      planner: CHANGE,
      storedText: 'name,total\nAli,400\nSara,30',
    });

    expect(outcome.kind).toBe(FileTurnOutcomeKind.REPLY);
    expect(jobOf(harness)?.texts).toMatchObject([{ content: 'name,total\nAli,500\nSara,30' }]);
  });

  it('changes nothing when the place is not the only one', async () => {
    const { harness, outcome } = await attached(['t.csv'], 'change 400 to 500', change, {
      planner: CHANGE,
      storedText: 'name,total\nAli,400\nSara,400',
    });

    expect(harness.transform).not.toHaveBeenCalled();
    expect(textOf(outcome)).toBe(FILE_TURN_REPLIES.en.badEdit);
  });

  it('works on whole rows and columns with the data engine', async () => {
    const { harness } = await attached(['t.csv'], 'only the first column', change, {
      planner: '{"ops":[{"type":"columns","keep":[1]}]}',
    });

    expect(jobOf(harness)?.ops).toEqual([{ type: FileOpType.COLUMNS, keep: [1] }]);
  });
});

describe('a change in words next to another type', () => {
  const asCsv = { action: FileAction.EDIT, outputFormats: ['csv'] };

  it('is made before the type changes', async () => {
    const { harness } = await attached(['t.xlsx'], 'set the total to 500, as csv', asCsv, {
      planner: CHANGE,
    });

    const [edit, convert] = jobsOf(harness);
    expect(edit).toMatchObject({ engine: FileEngineId.OFFICE_EDIT, outputFormats: ['xlsx'] });
    expect(convert).toMatchObject({ sources: [{ fileId: 'made-1' }], outputFormats: ['csv'] });
  });

  it('is not made up when only the type is asked for', async () => {
    const { harness } = await attached(['t.xlsx'], 'I need this as csv', asCsv, {
      planner: '{"only_convert":true}',
    });

    expect(jobsOf(harness)).toHaveLength(1);
    expect(jobOf(harness)).toMatchObject({ sources: [{ fileId: 'up-1' }], outputFormats: ['csv'] });
  });
});

describe('a file that would lose a part is not made', () => {
  it('refuses to write a source again that no model is given whole', async () => {
    const { harness, outcome } = await attached(
      ['notes.md'],
      'fix the spelling',
      { action: FileAction.EDIT },
      { storedText: 'a'.repeat(MAX_FILE_CONTENT_LENGTH + 1) },
    );

    expect(textOf(outcome)).toBe(FILE_ROUTE_REPLIES.en.sourceCut.replace('{name}', 'notes.md'));
    expect(harness.reserveFeature).not.toHaveBeenCalled();
  });
});

describe('the file behind a link', () => {
  const link = 'https://example.com/files/report.docx';

  it('is changed before it is handed over', async () => {
    const harness = buildHarness([], {
      planner: CHANGE,
    });

    const outcome = await harness.send(
      `${link} change the total to 500`,
      reading({ action: FileAction.EDIT, sources: ['LINK1'] }),
    );

    expect(jobOf(harness)).toMatchObject({ engine: FileEngineId.OFFICE_EDIT });
    expect(replyOf(outcome).metadata['deliveredFileIds']).toEqual(['made-2']);
  });

  it('is packed when a ZIP is asked for', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      `zip ${link}`,
      reading({ action: FileAction.ARCHIVE, sources: ['LINK1'], outputFormats: ['zip'] }),
    );

    expect(jobOf(harness)).toMatchObject({ outputFormats: ['zip'] });
    expect(replyOf(outcome).metadata['deliveredFileIds']).toEqual(['made-2']);
  });

  it('that is an archive to open is asked for as an attachment, not handed back', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      'unpack https://example.com/files/all.zip',
      reading({ action: FileAction.ARCHIVE, sources: ['LINK1'] }),
    );

    expect(textOf(outcome)).toBe(FILE_ROUTE_REPLIES.en.archiveLink);
    expect(replyOf(outcome).metadata).not.toHaveProperty('deliveredFileIds');
  });
});
