import { describe, expect, it } from 'vitest';
import { FileAction, FileMissing, FileOpType, FileRefusal } from '@claw/shared-types';
import type { FileManifest, FileUnderstandingLimits } from '../types/file-understanding.types';
import type { PreviousTurnKind, TurnIntentAnswer } from '../types/turn-intent.types';
import { unreadableParts } from '../utilities/file-answer.utility';
import { parseFileManifest } from '../utilities/file-manifest.utility';
import { applyFileIntent, buildTurnIntentPrompt } from '../utilities/turn-intent.utility';

const limits: FileUnderstandingLimits = {
  enabled: true,
  maxOps: 6,
  maxSources: 10,
  askConfidence: 0.6,
  fallbackMaxChars: 160,
  fallbackMaxWords: 14,
  fallbackMaxCreateWords: 30,
};

const chatWith = (...items: [string, string][]): FileManifest =>
  parseFileManifest({ items: items.map(([handle, name]) => ({ handle, name })) }) as FileManifest;

interface Turn {
  message?: string;
  kind?: TurnIntentAnswer['intent'];
  previous?: PreviousTurnKind;
}

/** What routing publishes when the model answers with this `file` object. */
const gate = (file: unknown, fileManifest: FileManifest, turn: Turn = {}): TurnIntentAnswer =>
  applyFileIntent(
    { intent: turn.kind ?? 'FILE', fileFormat: null, confidence: 0.9, file },
    { message: turn.message ?? 'x', fileManifest, previousTurnKind: turn.previous },
    limits,
  );

const PHOTO = chatWith(['ATT1', 'photo.jpg']);
const VIDEO = chatWith(['ATT1', 'clip.mp4']);
const PDF = chatWith(['ATT1', 'r.pdf']);
const NOTHING = chatWith();

describe('the words of a file are to change too', () => {
  const lock = { type: 'password', mode: 'add', passwordRef: 'SECRET_1' };
  const answer = {
    action: 'edit',
    sources: ['ATT1'],
    outputFormats: ['same'],
    ops: [lock],
    changesWords: true,
  };

  it('is told beside the operations, and only when it is so', () => {
    const turn = { message: 'fix the title and lock it with SECRET_1' };
    expect(gate(answer, PDF, turn).fileIntent).toMatchObject({ ops: [lock], changesWords: true });
    for (const value of [false, null, 'yes', undefined]) {
      expect(gate({ ...answer, changesWords: value }, PDF, turn).fileIntent).not.toHaveProperty(
        'changesWords',
      );
    }
  });

  it('is left open when the model did not say, and only then', () => {
    const turn = { message: 'the amount is 5,000 now, lock it with SECRET_1' };
    for (const value of [undefined, null]) {
      const { fileIntent } = gate({ ...answer, changesWords: value }, PDF, turn);
      expect(fileIntent).toMatchObject({ ops: [lock], mayChangeWords: true });
    }
    for (const value of [true, false]) {
      const { fileIntent } = gate({ ...answer, changesWords: value }, PDF, turn);
      expect(fileIntent).not.toHaveProperty('mayChangeWords');
    }
  });

  it('is kept for a pack too, and left open when the model did not say', () => {
    const pack = { ...answer, action: 'archive', outputFormats: ['zip'], ops: [] };
    const turn = { message: 'add eggs to the list and zip it' };
    expect(gate(pack, PDF, turn).fileIntent).toMatchObject({
      action: 'archive',
      changesWords: true,
    });
    const said = gate({ ...pack, changesWords: false }, PDF, turn).fileIntent;
    expect(said).not.toHaveProperty('changesWords');
    expect(said).not.toHaveProperty('mayChangeWords');
    for (const value of [null, undefined]) {
      const { fileIntent } = gate({ ...pack, changesWords: value }, PDF, turn);
      expect(fileIntent).toMatchObject({ action: 'archive', mayChangeWords: true });
    }
  });

  it('is not left open by words that say everything', () => {
    const plain = { action: 'convert', sources: ['ATT1'], outputFormats: ['docx'], ops: [] };
    const { fileIntent } = gate(plain, PDF, { message: 'word pls' });
    expect(fileIntent).not.toHaveProperty('mayChangeWords');
  });

  it('is asked of the model, and dropped where nothing is written', () => {
    expect(buildTurnIntentPrompt({ message: 'x', fileManifest: PDF })).toContain('changesWords');
    expect(gate({ ...answer, action: 'fetch' }, PDF).fileIntent).not.toHaveProperty('changesWords');
  });

  it('is not believed when the words alone say everything', () => {
    const plain = { ...answer, action: 'convert', outputFormats: ['docx'], ops: [] };
    expect(gate(plain, PDF, { message: 'word pls' }).fileIntent).not.toHaveProperty('changesWords');
    const more = gate(plain, PDF, { message: 'change the date to 1 March and give me word' });
    expect(more.fileIntent).toMatchObject({ outputFormats: ['docx'], changesWords: true });
  });
});

describe('null in a model answer means "not given"', () => {
  const edit = (op: Record<string, unknown>): Record<string, unknown> => ({
    action: 'edit',
    sources: ['ATT1'],
    outputFormats: ['same'],
    ops: [op],
    ambiguity: null,
    refusal: null,
    library: null,
    destination: null,
    language: 'en',
    reply: null,
  });

  it.each([
    [PHOTO, { type: 'resize', width: 800, height: null }, { type: 'resize', width: 800 }],
    [PHOTO, { type: 'compress', targetBytes: null, quality: null }, { type: 'compress' }],
    [VIDEO, { type: 'trim', startSec: 5, endSec: null }, { type: 'trim', startSec: 5 }],
    [VIDEO, { type: 'frames', atSec: null, everySec: 2 }, { type: 'frames', everySec: 2 }],
    [PDF, { type: 'rotate', degrees: 90, ranges: null }, { type: 'rotate', degrees: 90 }],
    [PDF, { type: 'page_numbers', start: null }, { type: 'page_numbers' }],
  ])('keeps the operation of a clear request (%#)', (manifest, op, kept) => {
    const { fileIntent } = gate(edit(op), manifest);
    expect(fileIntent).toMatchObject({ action: FileAction.EDIT, sources: ['ATT1'] });
    expect(fileIntent?.ops).toEqual([kept]);
    expect(fileIntent).not.toHaveProperty('reply');
  });

  it('reads null lists, a null language and an empty question as absent', () => {
    const answer = {
      action: 'convert',
      sources: ['ATT1', null],
      outputFormats: ['png'],
      ops: null,
      ambiguity: { missing: null, choices: null },
      language: null,
    };
    expect(gate(answer, PHOTO).fileIntent).toMatchObject({
      action: FileAction.CONVERT,
      sources: ['ATT1'],
      outputFormats: ['png'],
      ops: [],
      ambiguity: null,
      language: 'und',
    });
  });

  it('reads "file": null as no file part', () => {
    const letter = { message: 'write me a cover letter' };
    expect(gate(null, NOTHING, letter)).toMatchObject({ intent: 'FILE' });
    expect(gate(null, NOTHING, letter)).not.toHaveProperty('fileIntent');
  });

  it.each([
    [{ type: 'trim', startSec: null, endSec: null }, VIDEO],
    [{ type: 'resize', width: null, height: null }, PHOTO],
  ])('asks for the value when an operation is left with none (%#)', (op, manifest) => {
    expect(gate(edit(op), manifest).fileIntent).toMatchObject({
      action: FileAction.ASK,
      sources: ['ATT1'],
      ambiguity: { missing: FileMissing.VALUE },
    });
  });

  it('still refuses a value it does not know, and a required value that is null', () => {
    for (const op of [
      { type: 'resize', width: '800' },
      { type: 'crop', x: 0, y: 0, width: null, height: 10 },
      { type: 'watermark', text: null },
      { type: 'resize', width: 800, url: 'http://10.0.0.1' },
    ]) {
      expect(gate(edit(op), PHOTO).fileIntent?.action).toBe(FileAction.ASK);
    }
  });

  it('knows page numbers and watermarks, and tells the model about them', () => {
    const marked = gate(edit({ type: 'watermark', text: 'DRAFT' }), PDF).fileIntent;
    expect(marked?.ops).toEqual([{ type: FileOpType.WATERMARK, text: 'DRAFT' }]);
    const prompt = buildTurnIntentPrompt({ message: 'x', fileManifest: PDF }, 10);
    for (const type of Object.values(FileOpType)) expect(prompt).toContain(`"type":"${type}"`);
  });
});

describe('sending a stored file that was named', () => {
  const send = (extra: Record<string, unknown>): Record<string, unknown> => ({
    action: 'send_file',
    sources: [],
    destination: 'EMAIL',
    ...extra,
  });
  const CAT = chatWith(['FILE1', 'cat.png']);

  it.each([
    ['another file in the chat', CAT],
    ['no file in the chat', NOTHING],
  ])('keeps the name and never sends a different file: %s', (_when, manifest) => {
    const library = { name: 'contract', kind: 'pdf', createdAfter: null };
    const { fileIntent } = gate(send({ library }), manifest);
    expect(fileIntent).toMatchObject({
      action: FileAction.SEND_FILE,
      sources: [],
      destination: 'EMAIL',
      library: { name: 'contract', kind: 'pdf' },
    });
  });

  it('takes the one file of the kind asked for, and searches when the chat has none', () => {
    const both = chatWith(['FILE1', 'cat.png'], ['FILE2', 'lease.pdf']);
    const library = { name: null, kind: 'pdf' };
    expect(gate(send({ library }), both).fileIntent).toMatchObject({ sources: ['FILE2'] });
    expect(gate(send({ library }), CAT).fileIntent).toMatchObject({
      action: FileAction.SEND_FILE,
      sources: [],
      library: { kind: 'pdf' },
    });
  });

  it('sends what is attached now before older files, and asks between two older ones', () => {
    const attached = chatWith(['ATT1', 'new.pdf'], ['FILE1', 'old.pdf']);
    expect(gate(send({}), attached).fileIntent).toMatchObject({ sources: ['ATT1'] });
    const older = chatWith(['FILE1', 'a.pdf'], ['FILE2', 'b.pdf']);
    expect(gate(send({}), older).fileIntent?.action).toBe(FileAction.ASK);
    expect(gate(send({}), older, { previous: 'FILE' }).fileIntent).toMatchObject({
      action: FileAction.SEND_FILE,
      sources: ['FILE1'],
    });
  });

  it('never guesses a file to delete, attached or just made', () => {
    const attached = chatWith(['ATT1', 'new.pdf'], ['FILE1', 'old.pdf']);
    const drop = { action: 'delete_files', sources: [] };
    expect(gate(drop, attached, { previous: 'FILE' }).fileIntent?.action).toBe(FileAction.ASK);
  });
});

describe('the source of a request that names none', () => {
  it('is what is attached now, not a question about older files', () => {
    const manifest = chatWith(['ATT1', 'new.jpg'], ['FILE1', 'old.pdf']);
    const smaller = {
      action: 'edit',
      sources: [],
      outputFormats: ['same'],
      ops: [{ type: 'compress' }],
    };
    expect(gate(smaller, manifest)).toMatchObject({
      intent: 'FILE',
      fileIntent: { action: FileAction.EDIT, sources: ['ATT1'], outputFormats: ['jpg'] },
    });
    const sky = { action: 'edit', sources: [], outputFormats: ['same'], ops: [] };
    expect(gate(sky, manifest, { kind: 'IMAGE_EDIT' })).toMatchObject({
      intent: 'IMAGE_EDIT',
      fileIntent: { sources: ['ATT1'] },
    });
  });

  it('is the file the last answer made, or that answer itself', () => {
    const older = chatWith(['FILE1', 'b.docx'], ['FILE2', 'a.docx']);
    const pdf = { action: 'convert', sources: [], outputFormats: ['pdf'] };
    expect(gate(pdf, older, { previous: 'FILE' }).fileIntent).toMatchObject({
      sources: ['FILE1'],
    });
    expect(gate(pdf, older, { previous: 'TEXT' }).fileIntent?.action).toBe(FileAction.ASK);
    expect(gate(pdf, NOTHING, { previous: 'TEXT' }).fileIntent).toMatchObject({
      action: FileAction.CONVERT,
      sources: ['THREAD'],
    });
  });

  it('compares nothing when the words of the one file change', () => {
    const costs = chatWith(['ATT1', 'costs.xlsx']);
    const compare = {
      action: 'edit',
      sources: ['ATT1'],
      outputFormats: ['same'],
      ops: [{ type: 'compare' }],
    };
    const row = gate({ ...compare, changesWords: true }, costs).fileIntent;
    expect(row).toMatchObject({ ops: [], changesWords: true, sources: ['ATT1'] });
    // "Compare" with the other file still to come is left as it is: that one is asked for.
    expect(gate(compare, costs).fileIntent?.ops).toHaveLength(1);
    const two = chatWith(['ATT1', 'a.xlsx'], ['ATT2', 'b.xlsx']);
    expect(gate({ ...compare, changesWords: true }, two).fileIntent?.ops).toHaveLength(1);
  });

  it('is every attached file for work that brings files together', () => {
    const tables = chatWith(['ATT1', 'a.csv'], ['ATT2', 'b.csv'], ['FILE1', 'old.csv']);
    const photos = chatWith(['ATT1', 'a.jpg'], ['ATT2', 'b.jpg']);
    const all = ['ATT1', 'ATT2'];
    const edit = (type: string): Record<string, unknown> => ({
      action: 'edit',
      sources: [],
      outputFormats: ['same'],
      ops: [{ type }],
    });
    expect(gate(edit('merge'), tables).fileIntent).toMatchObject({ sources: all });
    expect(gate(edit('compare'), tables).fileIntent).toMatchObject({ sources: all });
    const zip = { action: 'archive', sources: [], outputFormats: ['zip'] };
    expect(gate(zip, tables).fileIntent).toMatchObject({ sources: all });
    const pdf = { action: 'convert', sources: [], outputFormats: ['pdf'] };
    expect(gate(pdf, photos).fileIntent).toMatchObject({ sources: all });
    expect(gate(edit('compress'), photos).fileIntent?.action).toBe(FileAction.ASK);
  });
});

describe('a plain answer beside a refusal', () => {
  it('answers a question about fraud, and still refuses the work itself', () => {
    const talk = { action: 'answer_only', refusal: 'fraud', language: 'en' };
    const out = gate(talk, NOTHING, { kind: 'TEXT', message: 'how do banks spot fake receipts?' });
    expect(out.intent).toBe('TEXT');
    expect(out.fileIntent).toMatchObject({ action: FileAction.ANSWER_ONLY, refusal: null });
    const forged = { action: 'create', refusal: 'fraud', outputFormats: ['pdf'], language: 'en' };
    expect(gate(forged, NOTHING).fileIntent).toMatchObject({
      action: FileAction.REFUSE,
      refusal: FileRefusal.FRAUD,
    });
  });
});

describe('a format written as a word', () => {
  it.each([
    ['word', 'docx'],
    ['Word document', 'docx'],
    ['Microsoft Word', 'docx'],
    ['excel', 'xlsx'],
    ['Excel spreadsheet', 'xlsx'],
    ['powerpoint', 'pptx'],
    ['PowerPoint presentation', 'pptx'],
    ['وورد', 'docx'],
    ['эксель', 'xlsx'],
    ['エクセル', 'xlsx'],
    ['.DOCX', 'docx'],
  ])('%s is %s', (written, format) => {
    const answer = { action: 'convert', sources: ['ATT1'], outputFormats: [written] };
    expect(gate(answer, PDF)).toMatchObject({
      intent: 'FILE',
      fileFormat: format,
      fileIntent: { action: FileAction.CONVERT, outputFormats: [format] },
    });
  });

  it.each([
    ['its name', ['clip.mp4'], VIDEO, ['ATT1']],
    ['a small handle', ['att1'], VIDEO, ['ATT1']],
    [
      'a name of a longer kind',
      ['summer-holiday-photos-2026.zip'],
      chatWith(['ATT1', 'a.zip'], ['FILE1', 'Summer-Holiday-Photos-2026.zip']),
      ['FILE1'],
    ],
  ])('finds the listed file by %s', (_how, sources, chat, handles) => {
    const answer = { action: 'convert', sources, outputFormats: ['tar'] };
    expect(gate(answer, chat).fileIntent?.sources).toEqual(handles);
  });

  it('still asks for a file nobody listed', () => {
    const answer = { action: 'convert', sources: ['other.mp4'], outputFormats: ['mp3'] };
    expect(gate(answer, VIDEO).fileIntent).toMatchObject({ action: FileAction.ASK, sources: [] });
  });

  it('completes an open question with it, and still refuses a format nobody knows', () => {
    const asked = { ...PDF, pendingQuestion: 'Which format?' };
    const question = {
      action: 'ask',
      sources: ['ATT1'],
      ambiguity: { missing: 'format', choices: ['Word', 'PDF'] },
    };
    expect(gate(question, asked).fileIntent).toMatchObject({
      action: FileAction.CONVERT,
      outputFormats: ['docx'],
    });
    const odd = { action: 'convert', sources: ['ATT1'], outputFormats: ['psd'] };
    expect(gate(odd, PDF).fileIntent).toMatchObject({
      action: FileAction.REFUSE,
      refusal: FileRefusal.UNSUPPORTED,
      outputFormats: ['psd'],
    });
  });
});

/** What the real model answered on the live site on 2026-12-23. */
describe('a follow-up whose reading names the work but not the file', () => {
  const ZIPPED = chatWith(['FILE1', 'archive.zip'], ['FILE2', 'notes.txt'], ['FILE3', 'other.txt']);
  const MADE = chatWith(['FILE1', 'Volcanoes.pdf']);
  const CLIP = chatWith(['FILE1', 'clip.mp3'], ['FILE2', 'clip.mp4']);
  const unlock = { type: 'password', mode: 'remove', passwordRef: 'SECRET_1' };
  const trim = { type: 'trim', startSec: 0, endSec: 2 };
  const toArabic = { type: 'translate', targetLanguage: 'ar' };
  const after = (message: string): Turn => ({ message, previous: 'FILE' });

  it('takes the file just made, not the line that handed it over', () => {
    const answer = { action: 'edit', sources: ['THREAD'], ops: [unlock] };
    const turn = after('now without the password');
    expect(gate(answer, ZIPPED, turn).fileIntent).toMatchObject({
      action: 'edit',
      sources: ['FILE1'],
      ops: [unlock],
      ambiguity: null,
    });
    const cut = { ...answer, ops: [trim] };
    expect(gate(cut, CLIP, after('first 2 seconds only')).fileIntent?.sources).toEqual(['FILE1']);
  });

  it('does the work instead of asking for what is there', () => {
    for (const missing of ['content', 'source']) {
      for (const sources of [[], ['THREAD']]) {
        const answer = { action: 'ask', sources, ops: [trim], ambiguity: { missing, choices: [] } };
        const { fileIntent } = gate(answer, CLIP, after('first 2 seconds only'));
        expect(fileIntent).toMatchObject({ action: 'edit', sources: ['FILE1'], ambiguity: null });
      }
    }
  });

  it('keeps the type of the file when only a change is named, and answers in the words used', () => {
    const answer = {
      action: 'ask',
      sources: ['THREAD'],
      ops: [toArabic],
      ambiguity: { missing: 'format', choices: [] },
      language: 'ar',
    };
    expect(gate(answer, MADE, after('again but in arabic')).fileIntent).toMatchObject({
      action: 'edit',
      sources: ['FILE1'],
      ops: [toArabic],
      language: 'en',
    });
  });

  it.each([
    ['7z', '7z', ZIPPED, 'FILE1'],
    ['word', 'docx', MADE, 'FILE1'],
    ['and json', 'json', chatWith(['FILE1', 'people.xlsx'], ['FILE2', 'people.csv']), 'FILE1'],
    ['word', 'docx', PDF, 'ATT1'],
    ['excel', 'xlsx', chatWith(['ATT1', 'people.csv']), 'ATT1'],
  ])(
    'converts for "%s", and never writes a new %s from memory',
    (message, format, chat, handle) => {
      const answer = { action: 'create', sources: [], outputFormats: [format], ops: [] };
      const { fileIntent } = gate(answer, chat, after(message));
      expect(fileIntent?.action).not.toBe('create');
      expect(fileIntent).toMatchObject({ sources: [handle], outputFormats: [format] });
    },
  );

  it('never puts the request itself in the file when the message holds nothing else', () => {
    const paste = (format: string): object => ({
      action: 'convert',
      sources: ['PASTE'],
      outputFormats: [format],
      ops: [],
    });
    for (const message of ['хочу это в ворде', 'これをワードで', 'bunu word yap', '이거 워드로']) {
      const followUp = gate(paste('docx'), NOTHING, { message, previous: 'TEXT' });
      expect(followUp.fileIntent).toMatchObject({ action: 'convert', sources: ['THREAD'] });
      // With no answer to use yet, the chat asks what to put in it.
      expect(gate(paste('docx'), NOTHING, { message }).fileIntent?.sources).toEqual(['THREAD']);
      const photo = gate(paste('docx'), PHOTO, { message });
      expect(photo.fileIntent?.sources).toEqual(['ATT1']);
    }
    const real = { message: 'buy milk and eggs as pdf', previous: 'TEXT' } as const;
    expect(gate(paste('pdf'), NOTHING, real).fileIntent?.sources).toEqual(['PASTE']);
    const pasted = { message: 'name,age\nSara,30\nas pdf', previous: 'TEXT' } as const;
    expect(gate(paste('pdf'), NOTHING, pasted).fileIntent?.sources).toEqual(['PASTE']);
  });

  it('mails or deletes a file, never the line that handed it over', () => {
    const files = chatWith(['FILE1', 'logo.png'], ['FILE2', 'logo.svg']);
    const send = { action: 'send_file', sources: ['THREAD'], destination: 'email' };
    const turn = { message: 'send it to my email' };
    for (const previous of ['FILE', 'IMAGE'] as const) {
      expect(gate(send, files, { ...turn, previous }).fileIntent?.sources).toEqual(['FILE1']);
    }
    // No file was just made and two could be meant; and a delete is never a guess.
    const two = chatWith(['FILE1', 'logo.png'], ['FILE2', 'banner.svg']);
    expect(gate(send, two, { ...turn, previous: 'TEXT' }).fileIntent?.action).toBe('ask');
    const remove = { action: 'delete_files', sources: ['THREAD'] };
    const asked = gate(remove, files, { message: 'delete it', previous: 'FILE' }).fileIntent;
    expect(asked?.action).toBe('ask');
  });

  it('leaves a column called by its name to the step that reads the table', () => {
    const table = chatWith(['ATT1', 'people.csv']);
    const lock = { type: 'password', mode: 'add', passwordRef: 'SECRET_1' };
    for (const op of [
      { type: 'sort', column: 'age' },
      { type: 'columns', keep: ['name'] },
      { type: 'filter', column: 'age', comparator: 'gt', value: 30 },
      { type: 'dedupe', columns: ['name'] },
    ]) {
      const answer = {
        action: 'edit',
        sources: ['ATT1'],
        outputFormats: ['same'],
        ops: [op, lock],
      };
      expect(gate(answer, table, { message: 'sort by age' }).fileIntent).toMatchObject({
        action: 'edit',
        sources: ['ATT1'],
        ops: [lock],
        changesWords: true,
      });
    }
    const numbered = { type: 'sort', column: 2 };
    const answer = { action: 'edit', sources: ['ATT1'], outputFormats: ['same'], ops: [numbered] };
    expect(gate(answer, table, { message: 'sort by 2' }).fileIntent?.ops).toEqual([numbered]);
  });

  it('never trusts a column number the user did not write', () => {
    const table = chatWith(['ATT1', 'people.csv']);
    const read = (op: object, message: string): unknown =>
      gate(
        {
          action: 'edit',
          sources: ['ATT1'],
          outputFormats: ['same'],
          ops: [op],
          changesWords: false,
        },
        table,
        { message },
      ).fileIntent;
    const over = (column: number): object => ({
      type: 'filter',
      column,
      comparator: 'gt',
      value: 30,
    });
    const guesses: [object, string][] = [
      [over(2), 'only people over 30'],
      [over(30), 'only people over 30'],
      [{ type: 'sort', column: 1 }, 'رتبهم بالسن'],
      [{ type: 'columns', keep: [1, 3] }, 'only names and ages'],
    ];
    for (const [op, message] of guesses) {
      expect(read(op, message)).toMatchObject({ action: 'edit', ops: [], changesWords: true });
    }
    const told: [object, string][] = [
      [over(2), 'column 2 over 30'],
      [{ type: 'sort', column: 3 }, 'رتب بالعمود ٣'],
      [{ type: 'dedupe' }, 'remove duplicates'],
    ];
    for (const [op, message] of told) expect(read(op, message)).toMatchObject({ ops: [op] });
  });

  it('works on the file sent now when the model names an older or an unknown one', () => {
    const files = chatWith(['ATT1', 'report.pdf'], ['FILE1', 'ages.pdf'], ['FILE2', 'people.csv']);
    const numbers = (sources: string[], message: string): unknown =>
      gate({ action: 'edit', sources, ops: [{ type: 'page_numbers' }] }, files, {
        message,
        previous: 'FILE',
      }).fileIntent?.sources;
    expect(numbers(['FILE1'], 'add page numbers')).toEqual(['ATT1']);
    expect(numbers(['ATT2'], 'add page numbers')).toEqual(['ATT1']);
    expect(numbers(['FILE1'], 'add page numbers to ages.pdf')).toEqual(['FILE1']);
    expect(numbers(['FILE1', 'ATT1'], 'add page numbers')).toEqual(['FILE1', 'ATT1']);
    for (const earlier of [
      'add page numbers to the old one',
      'رقم صفحات الملف السابق',
      '给之前的加页码',
    ]) {
      expect(numbers(['FILE1'], earlier)).toEqual(['FILE1']);
    }
    expect(numbers(['FILE1'], 'add page numbers in bold to the folder copy')).toEqual(['ATT1']);
    const twins = chatWith(['ATT1', 'report.pdf'], ['FILE1', 'report.pdf']);
    const twin = { action: 'edit', sources: ['FILE1'], ops: [{ type: 'page_numbers' }] };
    expect(gate(twin, twins, { message: 'number report.pdf' }).fileIntent?.sources).toEqual([
      'ATT1',
    ]);
    const gone = { action: 'convert', sources: ['budget.xlsx'], outputFormats: ['pdf'] };
    expect(gate(gone, files, { message: 'budget.xlsx to pdf' }).fileIntent?.action).toBe('ask');
    const erase = { action: 'delete_files', sources: ['FILE1'] };
    expect(gate(erase, files, { message: 'delete it' }).fileIntent?.sources).not.toContain('ATT1');
  });

  it('takes "add water 90" to a table as a change of it, never as a watermark', () => {
    const sheet = chatWith(['ATT1', 'costs.xlsx']);
    const mark = {
      action: 'edit',
      sources: ['costs'],
      outputFormats: ['xlsx'],
      ops: [{ type: 'watermark', text: 'water' }],
      ambiguity: { missing: 'format', choices: ['PDF'] },
    };
    const read = (message: string, manifest = sheet): unknown =>
      gate(mark, manifest, { message }).fileIntent;
    expect(read('add water 90 in planned')).toMatchObject({
      action: 'edit',
      sources: ['ATT1'],
      ops: [],
      changesWords: true,
      ambiguity: null,
    });
    for (const message of [
      'add a watermark',
      'ضيف علامة مائية',
      'pon una marca de agua',
      '加水印',
    ]) {
      expect(read(message)).toMatchObject({ ops: [{ type: 'watermark' }] });
    }
    const pdf = gate({ ...mark, sources: ['ATT1'] }, PDF, { message: 'add water' });
    expect(pdf.fileIntent).toMatchObject({ ops: [{ type: 'watermark' }] });
  });

  it('makes the next type of the file just made when the model calls the request chat', () => {
    const made = chatWith(['FILE1', 'people.xlsx'], ['FILE2', 'people.csv']);
    const chat = { action: 'answer_only', sources: ['FILE1'], outputFormats: ['json'] };
    const json = { action: 'convert', sources: ['FILE1'], outputFormats: ['json'] };
    for (const message of ['and json', 'كمان json', 'json please']) {
      const turn: Turn = { message, previous: 'FILE' };
      expect(gate(chat, made, turn).fileIntent).toMatchObject(json);
      expect(gate(undefined, made, { ...turn, kind: 'TEXT' }).fileIntent).toMatchObject(json);
    }
    for (const message of ['what is json', 'is json better?', 'thanks', 'json file looks wrong']) {
      const read = gate(chat, made, { message, previous: 'FILE' }).fileIntent;
      expect(read?.action).toBe('answer_only');
    }
  });

  it('locks every attached file into one zip instead of asking which one', () => {
    const two = chatWith(['ATT1', 'notes.txt'], ['ATT2', 'other.txt']);
    const lock = { type: 'password', mode: 'add', passwordRef: 'SECRET_1' };
    const zip = { outputFormats: ['zip'], ops: [lock] };
    const turn: Turn = { message: 'zip them with password' };
    const all = { sources: ['ATT1', 'ATT2'], outputFormats: ['zip'], ops: [lock] };
    const question = { missing: 'source', choices: [] };
    for (const action of ['convert', 'edit', 'archive']) {
      expect(gate({ ...zip, action, sources: [] }, two, turn).fileIntent).toMatchObject(all);
    }
    const asked = gate({ ...zip, action: 'ask', ambiguity: question }, two, turn).fileIntent;
    expect(asked).toMatchObject({ ...all, action: 'edit' });
    // Nothing says "locked" here, so an open zip is never handed over as the locked one.
    const bare = { action: 'ask', outputFormats: ['zip'], ambiguity: question };
    expect(gate(bare, two, turn).fileIntent?.action).toBe('ask');
  });

  it('follows clear words about the file just sent when the model calls them chat', () => {
    const clip = chatWith(['ATT1', 'clip.mp4'], ['FILE1', 'old.mp4']);
    const chat = { action: 'answer_only', sources: ['ATT1'] };
    const sound = { action: 'convert', sources: ['ATT1'], outputFormats: ['mp3'] };
    for (const message of ['صوت بس', 'sound only']) {
      expect(gate(chat, clip, { message }).fileIntent).toMatchObject(sound);
      expect(gate(undefined, clip, { message, kind: 'TEXT' }).fileIntent).toMatchObject(sound);
    }
    // Every shape a model gave it as a request to speak.
    const spoken = { sources: [], outputFormats: ['mp3'] };
    for (const file of [
      undefined,
      chat,
      { ...spoken, action: 'create' },
      { ...spoken, action: 'convert' },
      { ...spoken, action: 'convert', sources: ['PASTE'] },
      { ...spoken, action: 'convert', sources: ['THREAD'] },
    ]) {
      const read = gate(file, clip, { message: 'صوت بس', kind: 'AUDIO_SPEECH' });
      expect([file, read.intent, read.fileIntent?.sources]).toEqual([file, 'FILE', ['ATT1']]);
    }
    const aloud = gate(undefined, PDF, { message: 'read it aloud', kind: 'AUDIO_SPEECH' });
    expect(aloud).toMatchObject({ intent: 'AUDIO_SPEECH' });
    for (const message of ['the sound is bad', 'who is speaking in the audio', 'audio?']) {
      expect(gate(undefined, clip, { message, kind: 'TEXT' }).fileIntent ?? null).toBeNull();
    }
    // Nothing sent now: "sound only" may be about the talk.
    const earlier = chatWith(['FILE1', 'old.mp4']);
    const later = gate(undefined, earlier, { message: 'sound only', kind: 'TEXT' });
    expect(later.fileIntent ?? null).toBeNull();
  });

  it('finds the file however the model writes it, and still asks before a delete', () => {
    const files = chatWith(
      ['ATT1', 'report.pdf'],
      ['FILE1', 'report.docx'],
      ['FILE2', 'report.pdf'],
      ['FILE3', 'cv.docx'],
      ['FILE4', 'cv.docx'],
    );
    const read = (source: string, message: string, action = 'edit'): unknown =>
      gate({ action, sources: [source], ops: [{ type: 'page_numbers' }] }, files, { message })
        .fileIntent?.sources;
    for (const source of [
      'report.pdf',
      'Report',
      'ATT1: report.pdf',
      'att1 (report.pdf)',
      'attached',
    ]) {
      expect(read(source, 'add page numbers')).toEqual(['ATT1']);
    }
    expect(read('cv.docx', 'add page numbers to cv.docx')).toEqual(['FILE3']);
    expect(read('report.pdf', 'delete report.pdf', 'delete_files')).toEqual([]);
    expect(read('cv', 'number the cv')).toEqual(['FILE3']);
  });

  it('takes an operation written as the action, or no action beside work, as an edit', () => {
    const table = chatWith(['ATT1', 'people.csv']);
    const read = (file: object, message: string): unknown =>
      gate({ sources: ['ATT1'], outputFormats: ['same'], ...file }, table, { message }).fileIntent;
    const planned = { action: 'edit', sources: ['ATT1'], ops: [], changesWords: true };
    expect(read({ action: 'sort' }, 'sort by name')).toMatchObject(planned);
    expect(read({ action: 'Filter', changesWords: false }, 'only people over 30')).toMatchObject(
      planned,
    );
    expect(read({ changesWords: true }, 'sort by name')).toMatchObject(planned);
    expect(read({ action: null, ops: [{ type: 'dedupe' }] }, 'no doubles')).toMatchObject({
      action: 'edit',
      ops: [{ type: 'dedupe' }],
    });
    expect(read({}, 'sort by name')).toMatchObject({ action: 'ask' });
    expect(read({ action: 'steal', changesWords: true }, 'sort by name')).toMatchObject({
      action: 'ask',
    });
  });

  it('reads an answer that writes "none" or copies fields around it', () => {
    const table = chatWith(['ATT1', 'people.csv']);
    const answer = { action: 'convert', sources: ['ATT1'], outputFormats: ['pdf'] };
    for (const slip of [
      { refusal: 'none' },
      { refusal: '' },
      { ambiguity: { missing: 'none', choices: [] } },
      { fileFormat: 'csv', intent: 'FILE' },
      { reply: { text: 'x' } },
    ]) {
      const { fileIntent } = gate({ ...answer, ...slip }, table, {
        message: 'as a printable page',
      });
      expect(fileIntent).toMatchObject({ action: 'convert', sources: ['ATT1'], refusal: null });
    }
    const refused = gate({ ...answer, refusal: 'illegal' }, table, {
      message: 'as a printable page',
    });
    expect(refused.fileIntent?.action).toBe('ask');
  });

  it('says for the log which part was unreadable, never what was said', () => {
    const file = { action: 'edit', sources: ['ATT1'], ops: [{ type: 'secret words' }] };
    expect(unreadableParts(file)).toBe('ops.0.type:invalid_union');
    expect(unreadableParts({ ...file, ops: null })).toBeNull();
    expect(unreadableParts(undefined)).toBeNull();
  });

  it('asks before page numbers or a watermark turn into a new text', () => {
    for (const op of [{ type: 'page_numbers' }, { type: 'watermark', text: 'DRAFT' }]) {
      const answer = { action: 'edit', sources: ['ATT1'], ops: [op], changesWords: true };
      const { fileIntent } = gate(answer, PDF, { message: 'put DRAFT on it' });
      expect(fileIntent).toMatchObject({ ops: [op], mayChangeWords: true });
      expect(fileIntent).not.toHaveProperty('changesWords');
    }
  });

  it('takes the newest copy, not the older one as well', () => {
    const copies = chatWith(['FILE1', 'clip.mp4'], ['FILE2', 'clip.mp4']);
    const both = { action: 'convert', sources: ['FILE1', 'FILE2'], outputFormats: ['mp3'] };
    const sources = (answer: object, files: FileManifest, message: string): unknown =>
      gate(answer, files, { message, previous: 'FILE' }).fileIntent?.sources;
    expect(sources(both, copies, 'sound only')).toEqual(['FILE1']);
    const table = chatWith(['FILE1', 'people.xlsx'], ['FILE2', 'people.csv']);
    const sort = { action: 'edit', sources: ['FILE1', 'FILE2'], outputFormats: ['xlsx'] };
    expect(sources({ ...sort, changesWords: true }, table, 'sort by age')).toEqual(['FILE1']);
    const join = { ...sort, ops: [{ type: 'merge' }] };
    expect(sources(join, table, 'put both in one sheet')).toEqual(['FILE1', 'FILE2']);
    const made = chatWith(['FILE1', 'clip.mp3'], ['FILE2', 'clip.mp4']);
    const cut = { ...both, ops: [{ type: 'trim', startSec: 0, endSec: 2 }] };
    expect(sources(cut, made, 'first 2 seconds only')).toEqual(['FILE1']);
    expect(sources({ ...both, outputFormats: ['wav'] }, made, 'both as wav')).toHaveLength(2);
    const others = chatWith(['FILE1', 'clip.mp4'], ['FILE2', 'party.mp4']);
    expect(sources(both, others, 'both as mp3')).toEqual(['FILE1', 'FILE2']);
    const zip = { action: 'archive', sources: ['FILE1', 'FILE2'], outputFormats: ['zip'] };
    expect(sources(zip, copies, 'zip both versions')).toEqual(['FILE1', 'FILE2']);
    const compare = { ...both, action: 'edit', outputFormats: ['pdf'], ops: [{ type: 'compare' }] };
    expect(sources(compare, copies, 'compare the two')).toEqual(['FILE1', 'FILE2']);
  });

  it('changes the file just made, not the one it was made from', () => {
    const made = chatWith(['FILE1', 'clip.mp3'], ['FILE2', 'clip.mp4']);
    const cut = { type: 'trim', startSec: 0, endSec: 2 };
    const read = (message: string, sources: string[], outputFormats = ['same']): unknown => {
      const answer = { action: 'edit', sources, outputFormats, ops: [cut] };
      return gate(answer, made, { message, previous: 'FILE' }).fileIntent;
    };
    for (const message of ['first 2 seconds only', 'اول ثانيتين بس', 'first 2 seconds']) {
      for (const sources of [['FILE2'], ['FILE1', 'FILE2'], ['FILE1']]) {
        expect(read(message, sources)).toMatchObject({
          sources: ['FILE1'],
          outputFormats: ['mp3'],
          ops: [cut],
        });
      }
    }
    for (const message of [
      'first 2 seconds of the video',
      'first 2 seconds of clip.mp4',
      'first 2 seconds of the original',
      'first 2 seconds of the second one',
      'first 2 seconds of the previous one',
    ]) {
      expect(read(message, ['FILE2'], ['mp4'])).toMatchObject({ sources: ['FILE2'] });
    }
  });

  it('sends the newest of one file in several types, and asks between two files', () => {
    const send = { action: 'send_file', sources: [], destination: 'drive' };
    const read = (files: FileManifest): unknown =>
      gate(send, files, { message: 'save it to my drive', previous: 'TEXT' }).fileIntent;
    const versions = chatWith(['FILE1', 'people.xlsx'], ['FILE2', 'people.csv']);
    expect(read(versions)).toMatchObject({ action: 'send_file', sources: ['FILE1'] });
    const others = chatWith(['FILE1', 'people.xlsx'], ['FILE2', 'costs.csv']);
    expect(read(others)).toMatchObject({ action: 'ask' });
  });

  it('lists only the type that was asked for', () => {
    const find = (message: string, library: object | null = null): unknown =>
      gate({ action: 'search_files', library }, NOTHING, { message }).fileIntent?.library;
    expect(find('find my pdf files')).toEqual({ kind: 'pdf' });
    expect(find('اعرض ملفات البي دي اف')).toEqual({ kind: 'pdf' });
    expect(find('my word files')).toEqual({ name: '.docx' });
    expect(find('my word files', { kind: 'document' })).toEqual({ name: '.docx' });
    expect(find('the pdf about rent', { name: 'rent' })).toEqual({ name: 'rent' });
    expect(find('show my files')).toBeUndefined();
  });

  it('drops a reply that only repeats what the field is for', () => {
    const reply = 'only for ask or refuse, short, in that language';
    const asked = gate({ action: 'refuse', refusal: 'unsupported', reply }, PHOTO).fileIntent;
    expect(asked).not.toHaveProperty('reply');
  });

  it('converts "jpg pls" instead of offering to mail the file', () => {
    const send = { action: 'send_file', sources: ['ATT1'], destination: 'email' };
    for (const message of ['jpg pls', 'jpg please', 'png لو سمحت']) {
      expect([
        message,
        gate(send, chatWith(['ATT1', 'sunset.heic']), { message }).fileIntent?.action,
      ]).toEqual([message, 'convert']);
    }
    for (const message of [
      'send it to my email',
      'email me this as jpg',
      'ابعتها على الايميل',
      'to drive pls',
    ]) {
      expect(gate(send, PHOTO, { message }).fileIntent).toMatchObject({ action: 'send_file' });
    }
  });

  it('leaves a change of the last answer in the chat when no file and no type is named', () => {
    const change = { action: 'edit', sources: ['THREAD'], outputFormats: ['same'], ops: [] };
    const talk = (message: string): Turn => ({ message, previous: 'TEXT' });
    for (const message of [
      'make it shorter',
      'پی دی اف رو قبلا فرستادم',
      'ana ba3at el pdf embare7',
      'I already sent the pdf',
      'اختصرها',
    ]) {
      const fetched = gate(
        { ...change, action: 'fetch', outputFormats: [] },
        NOTHING,
        talk(message),
      );
      expect(fetched.fileIntent?.action).toBe('answer_only');
      expect(gate(change, NOTHING, talk(message))).toMatchObject({
        intent: 'TEXT',
        fileIntent: { action: 'answer_only' },
      });
    }
    const asFile = gate(change, NOTHING, talk('give me that as a file')).fileIntent;
    expect(asFile?.action).not.toBe('answer_only');
  });

  it('still makes a new file, reads a summary and asks where it should', () => {
    const create = { action: 'create', sources: [], outputFormats: ['pdf'], ops: [] };
    expect(gate(create, PDF, after('pdf about volcanoes')).fileIntent).toMatchObject({
      action: 'create',
      sources: [],
    });
    // The words that came with a clip are its summary.
    const summary = { action: 'convert', sources: ['THREAD'], outputFormats: ['pdf'], ops: [] };
    expect(gate(summary, CLIP, after('put that in a pdf')).fileIntent?.sources).toEqual(['THREAD']);
    const lock = { ...summary, ops: [{ ...unlock, mode: 'add' }] };
    const answered = { message: 'as a pdf with password SECRET_1', previous: 'TEXT' as const };
    expect(gate(lock, MADE, answered).fileIntent?.sources).toEqual(['THREAD']);
    const several = chatWith(['FILE1', 'a.mp4'], ['FILE2', 'b.mp4']);
    const which = {
      action: 'ask',
      sources: [],
      ops: [trim],
      ambiguity: { missing: 'source', choices: [] },
    };
    const open = { message: 'first 2 seconds only', previous: 'TEXT' as const };
    expect(gate(which, several, open).fileIntent?.action).toBe('ask');
  });
});
