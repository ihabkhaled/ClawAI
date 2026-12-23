import { describe, expect, it } from 'vitest';
import { FileAction, FileMissing, FileOpType, FileRefusal } from '@claw/shared-types';
import type { FileManifest, FileUnderstandingLimits } from '../types/file-understanding.types';
import type { PreviousTurnKind, TurnIntentAnswer } from '../types/turn-intent.types';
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
