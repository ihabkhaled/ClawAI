import {
  FileAction,
  type FileIntent,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  type FileSourceHandle,
} from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_ROUTE_REPLIES } from '../constants/file-route-replies.constants';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../types/file-turn.types';
import type { FileWork } from '../types/file-work.types';
import {
  buildHarness,
  file,
  type Harness,
  type HarnessOptions,
  jobOf,
  madeNothing,
  reading,
  replyOf,
} from './support/file-turn.harness';

// Two wishes in one short message, on files the user has: a dropped one is never silent.

const LOCK: FileOp = {
  type: FileOpType.PASSWORD,
  mode: FilePasswordMode.ADD,
  passwordRef: 'SECRET_1',
};
const SORT: FileOp = { type: FileOpType.SORT, column: 2, descending: true };

function ask(
  names: string | string[],
  words: string,
  intent: Partial<FileIntent>,
  options: HarnessOptions = {},
): { harness: Harness; outcome: Promise<FileTurnOutcome> } {
  const files = [names].flat().map((name, index) => file(`up-${String(index + 1)}`, name));
  const harness = buildHarness(files, options);
  const sources = files.map((_, index): FileSourceHandle => `ATT${index + 1}`);
  const outcome = harness.send(
    words,
    reading({ action: FileAction.EDIT, sources, outputFormats: ['same'], ...intent }),
    { fileIds: files.map(({ fileId }) => fileId) },
  );
  return { harness, outcome };
}

function workOf(outcome: FileTurnOutcome): FileWork {
  if (outcome.kind !== FileTurnOutcomeKind.WORK) {
    throw new Error(`expected work for a writer, got ${JSON.stringify(outcome)}`);
  }
  return outcome.work;
}

const cell = '{"operations":[{"kind":"set_cell","cell":"B2","value":9000}]}';
const swap = '{"operations":[{"kind":"replace_text","find":"400","replace":"500"}]}';

describe('the words are changed and something else is done', () => {
  it('in a workbook that keeps its type', async () => {
    const { harness, outcome } = ask(
      'budget.xlsx',
      'make rent 9000 and sort by cost',
      { ops: [SORT], changesWords: true },
      { planner: cell },
    );
    const { content } = replyOf(await outcome).response;

    expect(harness.askPlanner.mock.calls[0]?.[0]).toContain('"type":"sort"');
    expect(jobOf(harness, 0)).toMatchObject({
      sources: [{ fileId: 'up-1' }],
      texts: [{ content: expect.stringContaining('set_cell') }],
      ops: [],
      // It came back as "edited.xlsx" once.
      outputName: 'budget.xlsx',
    });
    expect(jobOf(harness, 1)).toMatchObject({
      sources: [{ fileId: 'made-1' }],
      ops: [SORT],
      outputFormats: ['xlsx'],
    });
    expect(content).toContain('The content is changed as you asked.');
    expect(content).toContain('Changes: sorting.');
  });

  it('in a table that gets another type', async () => {
    const { harness, outcome } = ask(
      'members.csv',
      'the total is 500, sort it, excel',
      { action: FileAction.CONVERT, outputFormats: ['xlsx'], ops: [SORT], changesWords: true },
      { planner: swap },
    );
    await outcome;

    expect(jobOf(harness, 0)?.texts?.[0]?.content).toBe('Total 500');
    expect(jobOf(harness, 1)).toMatchObject({ ops: [SORT], outputFormats: ['xlsx'] });
  });

  it('in a document that is made a locked PDF', async () => {
    const { harness, outcome } = ask(
      'lease.docx',
      'rent is 500, give me pdf locked with password Tiger-77',
      { action: FileAction.CONVERT, outputFormats: ['pdf'], ops: [LOCK], changesWords: true },
      { planner: swap, linkResult: undefined },
    );
    const { content } = replyOf(await outcome).response;

    expect(jobOf(harness, 0)?.texts?.[0]?.content).toContain('replace_text');
    expect(jobOf(harness, -1)).toMatchObject({
      ops: [LOCK],
      secrets: { SECRET_1: 'Tiger-77' },
      outputFormats: ['pdf'],
    });
    expect(content).toContain('Changes: password protection.');
  });

  it('in a document sent in its own type and in another: both are changed', async () => {
    const { harness, outcome } = ask(
      'lease.docx',
      'rent is 500, send it as pdf and word',
      { action: FileAction.CONVERT, outputFormats: ['pdf', 'docx'], changesWords: true },
      { planner: swap },
    );
    const { content } = replyOf(await outcome).response;

    // One edit for the PDF to be laid out from, one for the Word copy: both are handed over.
    const edits = harness.transform.mock.calls.filter(([call]) => (call.texts ?? []).length > 0);
    expect(edits).toHaveLength(2);
    expect(content).toContain('Here are 2 files');
    expect(content).not.toContain('Here is lease.docx.');
  });

  it('in a text file that is packed: the change is made, or said not to be', async () => {
    const { harness, outcome } = ask('todo.txt', 'add eggs to the list and zip it', {
      action: FileAction.ARCHIVE,
      outputFormats: ['zip'],
      changesWords: true,
    });
    const done = await outcome;
    const text = JSON.stringify(done);

    expect(text).toMatch(/only the requested change|The text inside was not changed/u);
    expect(
      harness.transform.mock.calls.length + harness.generate.mock.calls.length,
    ).toBeGreaterThan(0);
  });

  it('in a table that is packed: changed first, then packed', async () => {
    const { harness, outcome } = ask(
      'members.csv',
      'Karim is 20 now and zip it',
      { action: FileAction.ARCHIVE, outputFormats: ['zip'], changesWords: true },
      { planner: swap },
    );
    await outcome;

    expect(jobOf(harness, 0)?.texts?.[0]?.content).toBe('Total 500');
    expect(jobOf(harness, 1)).toMatchObject({
      sources: [{ fileId: 'made-1' }],
      outputFormats: ['zip'],
    });
  });

  it('in a PDF: written again, then locked', async () => {
    const { outcome } = ask(
      'invoice.pdf',
      'change the amount to 500 and lock it with password Tiger-77',
      { ops: [LOCK], changesWords: true },
    );
    const work = workOf(await outcome);

    expect(work).toMatchObject({
      format: 'PDF',
      wholeSources: ['up-1'],
      filename: 'invoice',
      finish: { ops: [LOCK], secrets: { SECRET_1: 'Tiger-77' } },
    });
    expect(work.instruction).toContain('only the requested change');
    expect(work.notes.join(' ')).toContain('the page layout is not kept');
    expect(work.instruction).not.toContain('Tiger-77');
  });

  it('in a text file that becomes a PDF', async () => {
    const { outcome } = ask('todo.txt', 'add eggs and make it pdf', {
      action: FileAction.CONVERT,
      outputFormats: ['pdf'],
      changesWords: true,
    });

    expect(workOf(await outcome).instruction).toContain('only the requested change');
  });

  it('in two documents that are joined', async () => {
    const { outcome } = ask(['lease.docx', 'annex.docx'], 'join them, rent is 500, lock it', {
      ops: [{ type: FileOpType.MERGE, order: [2, 1] }],
      outputFormats: ['pdf'],
      changesWords: true,
    });
    const work = workOf(await outcome);

    expect(work.instruction).toContain('"annex.docx", "lease.docx"');
    expect(work.instruction).toContain('complete text of all of them');
  });

  it('nothing is made when the change cannot be planned', async () => {
    const { harness, outcome } = ask(
      'budget.xlsx',
      'sort by cost and make it nicer',
      { ops: [SORT], changesWords: true },
      { planner: '{"operations":[]}' },
    );

    expect(replyOf(await outcome).response.content).toContain(
      'I could not turn that into a change',
    );
    expect(harness.transform).not.toHaveBeenCalled();
  });

  it('says so when the way taken cannot change the words', async () => {
    const { outcome } = ask(['old.xlsx', 'new.xlsx'], 'compare them and fix the title', {
      ops: [{ type: FileOpType.COMPARE }],
      outputFormats: ['xlsx'],
      changesWords: true,
    });

    expect(replyOf(await outcome).response.content).toContain('The text inside was not changed');
  });

  it('is told in the language of the request', () => {
    for (const replies of Object.values(FILE_ROUTE_REPLIES)) {
      expect(replies.changes).toContain('{what}');
      for (const key of ['unlocked', 'reworded', 'rewritten', 'wordsKept'] as const) {
        expect(replies[key].trim()).not.toBe('');
      }
    }
  });
});

describe('a PDF to change, with nothing else said by routing', () => {
  it('is written again when the request names a change', async () => {
    const { outcome } = ask(
      'invoice.pdf',
      'change the amount to 5,000',
      {},
      {
        planner: '{"only_convert":false}',
      },
    );

    expect(workOf(await outcome)).toMatchObject({ format: 'PDF', wholeSources: ['up-1'] });
  });

  it.each(['{"only_convert":true}', null])(
    'is asked about when it does not (%s)',
    async (planner) => {
      const { harness, outcome } = ask('invoice.pdf', 'edit this', {}, { planner });

      expect(replyOf(await outcome).response.content).toBe('What exactly should I change?');
      expect(madeNothing(harness)).toBe(true);
    },
  );
});

describe('something new in another language', () => {
  const create: Partial<FileIntent> = {
    action: FileAction.CREATE,
    outputFormats: ['docx'],
    ops: [{ type: FileOpType.TRANSLATE, targetLanguage: 'ar' }],
  };

  it.each(['report.docx', 'manual.pdf'])(
    'a summary of %s is written, not translated',
    async (name) => {
      const { harness, outcome } = ask(name, 'summarise it in arabic as word', create, {
        planner: '{"only_convert":false}',
      });
      const { instruction, wholeSources } = workOf(await outcome);

      expect(instruction).toContain('Write new content based on');
      expect(instruction).toContain('the code "ar"');
      expect(instruction).not.toContain('from its first line to its last');
      expect(wholeSources).toBeUndefined();
      expect(harness.generate).not.toHaveBeenCalled();
    },
  );

  it('a plain translation still brings the whole file', async () => {
    const { outcome } = ask('manual.pdf', 'ترجمه عربي وورد', create, {
      planner: '{"only_convert":true}',
    });

    expect(workOf(await outcome)).toMatchObject({
      wholeSources: ['up-1'],
      instruction: expect.stringContaining('from its first line to its last'),
    });
  });
});

describe('what was done stands under the file', () => {
  it.each([
    [['a.pdf', 'b.pdf'], [{ type: FileOpType.MERGE }, LOCK], 'joining files, password protection'],
    ['a.pdf', [{ ...LOCK, mode: FilePasswordMode.REMOVE }], 'removing the password'],
    ['clip.mp4', [{ type: FileOpType.MUTE }], 'removing the sound'],
  ] as [string | string[], FileOp[], string][])('%s', async (names, ops, said) => {
    const { outcome } = ask(names, 'do it, password Tiger-77', { ops });

    expect(replyOf(await outcome).response.content).toContain(`Changes: ${said}.`);
  });

  it('and nothing is said about a plain conversion', async () => {
    const { outcome } = ask('a.csv', 'excel', {
      action: FileAction.CONVERT,
      outputFormats: ['xlsx'],
    });

    expect(replyOf(await outcome).response.content).toBe('Here is made-1.xlsx.');
  });
});

describe('a wish that no single operation names', () => {
  const pages: FileOp = { type: FileOpType.PAGES, ranges: [{ from: 1, to: 2 }] };
  const search = 'make the text selectable and lock with password Tiger-77';

  it('makes the text of a scan selectable, then locks it', async () => {
    const { harness, outcome } = ask('scan.pdf', search, {
      action: FileAction.CONVERT,
      outputFormats: ['pdf'],
      ops: [LOCK],
    });
    await outcome;
    expect(jobOf(harness, 0)).toMatchObject({ action: 'convert', engine: 'ocr', ops: [] });
    expect(jobOf(harness, 1)).toMatchObject({ ops: [LOCK], outputFormats: ['pdf'] });
  });

  it.each([
    'searchable pdf please',
    'ocr this',
    'خلي النص قابل للتحديد',
    '把它变成可搜索的PDF',
    'сделай pdf с возможностью поиска',
  ])('reads the pages again for: %s', async (words) => {
    const { harness, outcome } = ask('scan.pdf', words, { ops: [] });
    await outcome;
    expect(jobOf(harness, 0)).toMatchObject({ engine: 'ocr', outputFormats: ['pdf'] });
  });

  it('does not do that for a page that is only cut', async () => {
    const { harness, outcome } = ask('scan.pdf', 'first two pages', { ops: [pages] });
    await outcome;
    expect(jobOf(harness, 0)?.engine).toBeUndefined();
  });

  it('compares two files and locks the report', async () => {
    const { harness, outcome } = ask(
      ['lease.docx', 'annex.docx'],
      'compare them and lock the report pdf with password Tiger-77',
      { outputFormats: ['pdf'], ops: [{ type: FileOpType.COMPARE }, LOCK] },
    );
    const { content } = replyOf(await outcome).response;
    expect(jobOf(harness, 0)).toMatchObject({ ops: [{ type: FileOpType.COMPARE }] });
    expect(jobOf(harness, -1)).toMatchObject({ ops: [LOCK], outputFormats: ['pdf'] });
    expect(content).not.toContain('cannot');
  });

  it('takes the table of a document into a workbook', async () => {
    const { outcome } = ask('report.docx', 'table of the report as excel', {
      action: FileAction.CONVERT,
      outputFormats: ['xlsx'],
    });
    expect(workOf(await outcome)).toMatchObject({ format: 'XLSX', wholeSources: ['up-1'] });
  });

  it('lays subtitles into a clip, and says they are a track', async () => {
    const { harness, outcome } = ask(['clip.mp4', 'film.srt'], 'burn the subtitles in', {
      ops: [{ type: FileOpType.MERGE }],
    });
    const { content } = replyOf(await outcome).response;
    // With the merge the engine refuses the pair: that one is for clips behind each other.
    expect(jobOf(harness, 0)).toMatchObject({ ops: [], outputFormats: ['mp4'] });
    expect(content).toContain(FILE_ROUTE_REPLIES.en.subtitleTrack);
  });
});
