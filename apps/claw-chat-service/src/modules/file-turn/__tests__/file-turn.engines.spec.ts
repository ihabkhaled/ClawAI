import {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileOpType,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import {
  after,
  buildHarness,
  file,
  jobOf,
  madeNothing,
  reading,
  replyOf,
} from './support/file-turn.harness';

/** Each kind of file work reaches its own engine with the right job. */
describe('the engines', () => {
  it('reads the words off a PDF that has none in it', async () => {
    const harness = after('scan.pdf', {
      jobs: [
        [
          {
            format: FileFormat.TXT,
            ok: false,
            errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
            errorParams: { reason: 'no_text_layer' },
          },
        ],
      ],
    });

    await harness.send('txt', reading({ action: FileAction.CONVERT, outputFormats: ['txt'] }));

    expect(jobOf(harness, 1)).toMatchObject({
      engine: FileEngineId.OCR,
      reservation: { operationIndex: 1 },
    });
  });

  it('compares the older file with the newer one', async () => {
    const harness = after('old.docx');
    harness.stored.set('up-2', file('up-2', 'new.docx'));

    await harness.send(
      'what changed?',
      reading({
        action: FileAction.CONVERT,
        sources: ['ATT1', 'FILE1'],
        ops: [{ type: FileOpType.COMPARE }],
      }),
      { fileIds: ['up-2'] },
    );

    expect(jobOf(harness)).toMatchObject({
      sources: [{ fileId: 'up-1' }, { fileId: 'up-2' }],
      ops: [{ type: FileOpType.COMPARE }],
      outputFormats: ['docx'],
    });
  });

  it('asks for the second file of a comparison', async () => {
    const harness = after('old.docx');

    const outcome = await harness.send(
      'compare them',
      reading({ action: FileAction.CONVERT, ops: [{ type: FileOpType.COMPARE }] }),
    );

    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.askTwo);
  });

  it('fills a letter from a table, one file per row, as a ZIP', async () => {
    const harness = buildHarness([file('t', 'letter.docx'), file('d', 'names.csv')]);

    await harness.send(
      'one letter for each person',
      reading({
        action: FileAction.CREATE,
        sources: ['ATT1', 'ATT2'],
        ops: [{ type: FileOpType.MAIL_MERGE }],
      }),
      { fileIds: ['t', 'd'] },
    );

    expect(jobOf(harness)).toMatchObject({
      sources: [{ fileId: 't' }, { fileId: 'd' }],
      outputFormats: ['zip'],
    });
  });

  it('makes a slideshow of photos even when routing calls the turn a video', async () => {
    const harness = buildHarness([file('a', 'a.jpg'), file('b', 'b.jpg')]);

    await harness.send(
      'a video of these',
      reading({ action: FileAction.CREATE, sources: ['ATT1', 'ATT2'], outputFormats: ['mp4'] }),
      { fileIds: ['a', 'b'], kind: 'VIDEO' },
    );

    expect(jobOf(harness)?.outputFormats).toEqual(['mp4']);
  });

  it('leaves a picture from words to the picture models', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      'draw a cat',
      reading({ action: FileAction.CREATE, outputFormats: ['png'] }),
      { kind: 'IMAGE_GENERATE' },
    );

    expect(outcome.kind).toBe(FileTurnOutcomeKind.NONE);
  });

  it('translates a whole document in its own layout, without a writer', async () => {
    const harness = after('contract.docx');

    await harness.send(
      'translate it to French',
      reading({
        action: FileAction.EDIT,
        outputFormats: ['same'],
        ops: [{ type: FileOpType.TRANSLATE, targetLanguage: 'fr' }],
      }),
    );

    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({
      kind: 'TRANSLATION',
      format: 'DOCX',
      sourceFileId: 'up-1',
      targetLanguage: 'fr',
      filename: 'contract-fr',
    });
  });

  it('turns pasted rows into a sheet without a model retyping them', async () => {
    const harness = buildHarness();

    await harness.send(
      'make this an excel:\nname,age\nAda,36\nAlan,41',
      reading({ action: FileAction.CONVERT, sources: ['PASTE'], outputFormats: ['xlsx'] }),
    );

    expect(jobOf(harness)).toMatchObject({
      sources: [],
      texts: [{ format: 'csv', content: 'name,age\nAda,36\nAlan,41' }],
      outputFormats: ['xlsx'],
    });
  });

  it('changes a cell with exact edits, and changes nothing when no exact edit is found', async () => {
    const plan = '{"operations":[{"kind":"set_cell","cell":"B2","value":500}]}';
    const intent = reading({ action: FileAction.EDIT, outputFormats: ['same'] });
    const sure = after('budget.xlsx', { planner: plan });
    const unsure = after('budget.xlsx', { planner: '{"operations":[]}' });

    await sure.send('change the total to 500', intent);
    const outcome = await unsure.send('change the total to 500', intent);

    expect(jobOf(sure)).toMatchObject({
      engine: FileEngineId.OFFICE_EDIT,
      texts: [{ format: 'json', content: plan }],
    });
    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.badEdit);
    expect(unsure.transform).not.toHaveBeenCalled();
  });

  it('reads a workbook by address and never writes over a cell the plan is wrong about', async () => {
    const cells = {
      sheets: [{ name: 'Budget', cells: [{ ref: 'B2', value: '400' }] }],
      cut: false,
    };
    const change = (was: string): string =>
      JSON.stringify({ operations: [{ kind: 'set_cell', cell: 'B2', value: 500, was }] });
    const intent = reading({ action: FileAction.EDIT, outputFormats: ['same'] });
    const right = after('budget.xlsx', { planner: change('400'), cells });
    const wrong = after('budget.xlsx', { planner: change('Rent'), cells });

    await right.send('change the total to 500', intent);
    const outcome = await wrong.send('change the total to 500', intent);

    const content = '{"operations":[{"kind":"set_cell","cell":"B2","value":500}]}';
    expect(jobOf(right)).toMatchObject({ texts: [{ format: 'json', content }] });
    expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.badEdit);
    expect(wrong.transform).not.toHaveBeenCalled();
  });

  it('deletes a row only when a second look agrees that it is the one asked for', async () => {
    const cells = {
      sheets: [
        {
          name: 'Budget',
          cells: [
            { ref: 'A2', value: 'Tea' },
            { ref: 'B2', value: '40' },
          ],
        },
      ],
      cut: false,
    };
    const planner = JSON.stringify({
      operations: [{ kind: 'delete_rows', rows: [2], was: 'Tea', same: true }],
    });
    const intent = reading({ action: FileAction.EDIT, outputFormats: ['same'] });
    const sure = after('budget.xlsx', { planner, cells, removal: '{"asked":[true]}' });

    const made = await sure.send('remove tea', intent);

    const content = '{"operations":[{"kind":"delete_rows","sheet":"Budget","rows":[2]}]}';
    expect(jobOf(sure)).toMatchObject({ texts: [{ format: 'json', content }] });
    expect(replyOf(made).response.content).toContain('`− Tea, 40`');
    expect(sure.askPlanner.mock.calls.at(1)?.at(0)).toContain('1. row 2, which holds "Tea, 40"');
    // Asked for coffee, a model takes the tea. An answer about fewer rows, or none, is no yes.
    for (const removal of ['{"asked":[false]}', '{"asked":[true,true]}', '{"asked":[]}', 'sure']) {
      const unsure = after('budget.xlsx', { planner, cells, removal });
      const outcome = await unsure.send('remove coffee', intent);
      expect(replyOf(outcome).response.content).toBe(FILE_TURN_REPLIES.en.badEdit);
      expect(unsure.transform).not.toHaveBeenCalled();
    }
  });

  it('lays a Word file out as a PDF from its own text and says the design is gone', async () => {
    const harness = after('letter.docx');

    const outcome = await harness.send(
      'pdf',
      reading({ action: FileAction.CONVERT, outputFormats: ['pdf'] }),
    );

    expect(harness.deliver.mock.calls.at(0)?.at(0)).toMatchObject({
      fileId: 'up-1',
      format: 'pdf',
    });
    expect(replyOf(outcome).response.content).toContain(FILE_TURN_REPLIES.en.layoutLost);
  });

  it('makes a book of a Word file with the converter, which keeps its chapters', async () => {
    const harness = after('novel.docx');

    await harness.send('epub', reading({ action: FileAction.CONVERT, outputFormats: ['epub'] }));

    expect(jobOf(harness)).toMatchObject({
      sources: [{ fileId: 'up-1' }],
      outputFormats: ['epub'],
    });
    expect(harness.deliver).not.toHaveBeenCalled();
  });

  it('makes a book of a PDF from its text and says the layout is gone', async () => {
    const harness = after('novel.pdf');

    const outcome = await harness.send(
      'epub',
      reading({ action: FileAction.CONVERT, outputFormats: ['epub'] }),
    );

    // Asked for as Markdown, the link step stored a second file nobody had asked for.
    const read = harness.deliver.mock.calls.at(0)?.at(0);
    expect(read).toMatchObject({ fileId: 'up-1', format: 'docx' });
    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({
      kind: 'NICHE',
      format: 'EPUB',
      filename: 'novel',
    });
    expect(replyOf(outcome).response.content).toContain(FILE_TURN_REPLIES.en.layoutLost);
  });

  it.each([
    ['clip.mp4', 'docx'],
    ['board.jpg', 'tex'],
    ['people.xlsx', 'vcf'],
  ])('has a model write what no program can take out of %s as %s', async (name, format) => {
    const harness = after(name);

    const outcome = await harness.send(
      format,
      reading({ action: FileAction.CONVERT, outputFormats: [format] }),
    );

    expect(outcome).toMatchObject({
      kind: FileTurnOutcomeKind.WORK,
      work: { format: format.toUpperCase() },
      fileIds: ['up-1'],
    });
  });

  it('never hands back only the first of two files', async () => {
    const harness = buildHarness([file('a', 'a.zip'), file('b', 'b.7z')]);

    await harness.send(
      'one archive please',
      reading({ action: FileAction.ARCHIVE, outputFormats: ['zip'] }),
      { fileIds: ['a', 'b'] },
    );

    expect(jobOf(harness)?.sources).toHaveLength(2);
  });

  it('joins two sheets when asked to put them together', async () => {
    const harness = buildHarness([file('a', 'a.xlsx'), file('b', 'b.csv')]);

    await harness.send(
      'junta os dois',
      reading({ action: FileAction.EDIT, outputFormats: ['xlsx'], language: 'pt' }),
      { fileIds: ['a', 'b'] },
    );

    expect(jobOf(harness)).toMatchObject({ ops: [{ type: FileOpType.MERGE }] });
  });

  it('packs a file of a type nothing else here reads', async () => {
    const harness = after('main.rs');

    await harness.send('zip', reading({ action: FileAction.ARCHIVE, outputFormats: ['zip'] }));

    expect(jobOf(harness)).toMatchObject({ action: FileAction.ARCHIVE, outputFormats: ['zip'] });
  });

  it('does not start the work of an engine that is switched off', async () => {
    const harness = after('clip.mp4', { engines: [FileEngineId.IMAGE] });

    const outcome = await harness.send(
      'mp3',
      reading({ action: FileAction.CONVERT, outputFormats: ['mp3'] }),
    );

    expect(madeNothing(harness)).toBe(true);
    expect(replyOf(outcome).response.content).toContain('MP3');
  });

  it('writes data as JSON for the converter, never as text a model lined up', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      'a yaml of three sample users',
      reading({ action: FileAction.CREATE, outputFormats: ['yaml'] }),
    );

    expect(outcome).toMatchObject({ work: { format: 'JSON', convertTo: 'yaml' } });
  });
});

describe('links', () => {
  const PHOTO = 'https://example.com/cat.png';

  it('hands one link in one type to the link step itself', async () => {
    const harness = buildHarness();

    const outcome = await harness.send(
      `${PHOTO} jpg`,
      reading({ action: FileAction.CONVERT, sources: ['LINK1'], outputFormats: ['jpg'] }),
    );

    expect(harness.deliver).toHaveBeenCalledOnce();
    expect(harness.deliver.mock.calls.at(0)?.at(0)).toMatchObject({ url: PHOTO, format: 'jpg' });
    expect(harness.transform).not.toHaveBeenCalled();
    expect(replyOf(outcome).metadata['deliveredFileIds']).toEqual(['linked-1']);
  });

  it('fetches the bytes first when an engine has to work on them', async () => {
    const harness = buildHarness();

    await harness.send(
      'https://example.com/talk.mp4 mp3',
      reading({ action: FileAction.CONVERT, sources: ['LINK1'], outputFormats: ['mp3'] }),
    );

    expect(harness.deliver.mock.calls.at(0)?.at(0)).toMatchObject({ format: 'original' });
    expect(jobOf(harness)).toMatchObject({ sources: [{ fileId: 'linked-1' }] });
  });

  it('says why a link could not be opened, and starts nothing on it', async () => {
    const harness = buildHarness([], { linkResult: { sourceName: 'talk.mp4' } });

    const outcome = await harness.send(
      'https://example.com/talk.mp4 mp3',
      reading({ action: FileAction.CONVERT, sources: ['LINK1'], outputFormats: ['mp3'] }),
    );

    expect(harness.transform).not.toHaveBeenCalled();
    expect(replyOf(outcome).metadata['deliveredFileIds']).toBeUndefined();
  });
});
