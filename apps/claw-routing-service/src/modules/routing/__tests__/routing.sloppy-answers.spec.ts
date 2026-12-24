import type { FileIntent } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';
import edits from '../../../../../../tools/file-cases/short/short-edits.json';
import groups from '../../../../../../tools/file-cases/short/short-messages.json';
import type { TurnIntentAnswer } from '../types/turn-intent.types';
import { languageOfWords } from '../utilities/file-language.utility';
import { asksForADocument } from '../utilities/file-pointer.utility';
import { applyFileIntent } from '../utilities/turn-intent.utility';
import { contextOf, type FileCase, limits, written } from './support/file-case';
import { CHAT_SLIPS, EMPTY_FILES, goodAnswer, SLIPS } from './support/sloppy-answers';

/** The short messages again, now with a model that understood them and got the shape wrong. */
const ROWS = [...Object.entries(groups), ...Object.entries(edits)].flatMap(([group, { rows }]) =>
  (rows as unknown as FileCase[]).map((row) => ({ group, row })),
);
const REQUESTS = ROWS.filter(({ row }) => row[2] !== 'chat');
const CHATS = ROWS.filter(({ row }) => row[2] === 'chat');

function answered([message, chat]: FileCase, file: unknown, intent = 'TEXT'): TurnIntentAnswer {
  const { manifest: fileManifest, previousTurnKind } = contextOf(chat);
  const answer = { intent, fileFormat: null, confidence: 0.9, file } as TurnIntentAnswer;
  return applyFileIntent(answer, { message, fileManifest, previousTurnKind }, limits);
}

const gated = (row: FileCase, file: unknown): FileIntent | undefined =>
  answered(row, file).fileIntent;

describe('a model that understood and answered badly', () => {
  it.each(Object.entries(SLIPS))('still gets the file made: %s', (_slip, spoil) => {
    const wrong = REQUESTS.flatMap(({ row }) => {
      const intent = gated(row, spoil({ ...goodAnswer(row[2]), language: 'en' }));
      const got = intent === undefined ? 'chat' : written(intent);
      return got === row[2] ? [] : [`${row[0]}: ${got}, wanted ${row[2]}`];
    });
    expect(wrong).toStrictEqual([]);
  });

  it.each(Object.entries(CHAT_SLIPS))('never makes a file of ordinary chat: %s', (_slip, file) => {
    const wrong = CHATS.flatMap(({ row }) => {
      const intent = gated(row, file);
      return intent === undefined || intent.action === 'answer_only' ? [] : [row[0]];
    });
    expect(wrong).toStrictEqual([]);
  });
});

describe('a model that says "file" and nothing else', () => {
  const BARE = CHATS.filter(({ row }) => row[1] === 'none' || row[1] === 'text');
  /** They name a file of the user, and the model calls it file work: "which one?" is the answer. */
  const NAMES_A_FILE = new Set([
    'sếp cần file excel',
    'امسح الملف',
    'ابعتلي ملف',
    'امسح كل الملفات',
    'delete my file',
  ]);

  it.each(Object.entries(EMPTY_FILES))('leaves chat about no file to chat: %s', (_slip, file) => {
    const wrong = BARE.flatMap(({ row }) => {
      const { intent, fileIntent } = answered(row, file, 'FILE');
      // "make a resume", which the model itself calls a file: written as one, as before.
      const isWritten =
        fileIntent === undefined && (file ?? null) === null && asksForADocument(row[0]);
      const wanted = NAMES_A_FILE.has(row[0]) ? 'ask' : 'answer_only';
      const isChat = intent === 'TEXT' && fileIntent?.action === wanted;
      return isChat || isWritten ? [] : [`${row[0]}: ${intent} ${String(fileIntent?.action)}`];
    });
    expect(wrong).toStrictEqual([]);
  });

  it.each([
    ['convert my file', 'none'],
    ['عدل الملف ده', 'text'],
    ['compress my video please', 'none'],
    ['حول الصورة', 'none'],
    ['modifie mon document', 'none'],
    ['ändere die Datei', 'text'],
    ['مش عارف اعمل ايه في الموضوع ده', 'att:cv.pdf'],
    ['do that thing', 'made:cv.pdf'],
  ])('still asks when the words or the chat point to a file: %s (%s)', (message, chat) => {
    expect(answered([message, chat, ''], {}, 'FILE').fileIntent?.action).toBe('ask');
  });

  it('still makes the new document the model named a type for', () => {
    const answer = { intent: 'FILE', fileFormat: 'pdf', confidence: 0.9 } as TurnIntentAnswer;
    const request = { message: 'everything we said, nicely', fileManifest: { items: [] } };
    expect(applyFileIntent(answer, request, limits)).toMatchObject({
      intent: 'FILE',
      fileFormat: 'pdf',
    });
  });
});

describe('the language of a request no model has read', () => {
  /** The ways of writing that are no language of their own, and what is answered alike. */
  const SPOKEN = new Map([
    ...['arz', 'afb', 'apc', 'franco', 'ar-en'].map((group): [string, string] => [group, 'ar']),
    ['hi-latn', 'hi'],
    ['zh-Hant', 'zh'],
    ['da', 'sv'],
    ['no', 'sv'],
  ]);

  it('is never taken for another one', () => {
    const wrong = REQUESTS.flatMap(({ group, row: [message] }) => {
      const read = languageOfWords(message);
      return read === 'und' || read === (SPOKEN.get(group) ?? group) ? [] : [`${message}: ${read}`];
    });
    expect(wrong).toStrictEqual([]);
  });

  it.each([
    ['7awelha pdf', 'ar'],
    ['make it وورد', 'und'],
    ['non, en png', 'fr'],
    ['nein, als pdf', 'de'],
    ['لا، pdf', 'ar'],
    ['pásalo a pdf', 'es'],
    ['pdf', 'und'],
  ])('%s is %s', (message, language) => {
    expect(languageOfWords(message)).toBe(language);
  });
});
