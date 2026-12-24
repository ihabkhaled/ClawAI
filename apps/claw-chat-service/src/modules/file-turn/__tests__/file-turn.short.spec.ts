import type { FileIntent } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import edits from '../../../../../../tools/file-cases/short/short-edits.json';
import groups from '../../../../../../tools/file-cases/short/short-messages.json';
import { MessageRole } from '../../../generated/prisma';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileTurnOutcome } from '../types/file-turn.types';
import { fileTurnLocale } from '../utilities/file-turn-locale.utility';
import {
  buildHarness,
  file,
  type Harness,
  madeNothing,
  reading,
  replyOf,
} from './support/file-turn.harness';

/**
 * Messages of a few words in 40 languages through the real file turn. Routing's own spec proves how
 * they are read; this one proves what is then done: the right file, the right type, and an answer in
 * the language of the message that names only things the user has seen.
 */
type Row = [message: string, chat: string, wanted: string];

const ANSWER = 'The plan:\n\n| Item | Cost |\n| --- | --- |\n| Rent | 400 |\n| Food | 150 |';
const ARABIC = /\p{Script=Arabic}/u;
const OUR_OWN_NAMES = /\b(?:THREAD|PASTE|(?:ATT|FILE|LINK)\d)\b/u;
/** The groups that are a way of writing, by the language routing names for them. */
const TAGS = new Map([
  ['franco', 'ar'],
  ['ar-en', 'ar'],
  ['hi-latn', 'hi'],
]);

/** `ATT1>png`, `ATT1~jpg` (smaller), `ATT1,ATT2>zip`, `THREAD>pdf`, `new>docx`. */
function intentOf(wanted: string): Partial<FileIntent> {
  const [, from = '', sign = '', format = ''] = /^([^>~]+)([>~])(.+)$/u.exec(wanted) ?? [];
  if (sign === '~') {
    return {
      action: 'edit',
      sources: [from],
      outputFormats: ['same'],
      ops: [{ type: 'compress', quality: 'medium' }],
    } as Partial<FileIntent>;
  }
  const makes = from === 'new' ? 'create' : 'convert';
  return {
    action: format === 'zip' ? 'archive' : makes,
    sources: from === 'new' ? [] : from.split(','),
    outputFormats: [format],
  } as Partial<FileIntent>;
}

async function turnOf(
  message: string,
  chat: string,
  turnIntent: ReturnType<typeof reading> | null,
  found: string[] = [],
): Promise<{ harness: Harness; outcome: FileTurnOutcome }> {
  const shown = chat.split(' + ').flatMap((part, index) => {
    const [where = '', name] = part.split(':');
    return name === undefined ? [] : [{ where, file: file(`f-${String(index + 1)}`, name) }];
  });
  const stored = found.map((name, index) => file(`stored-${String(index + 1)}`, name));
  const harness = buildHarness([...shown.map((each) => each.file), ...stored], { found: stored });
  const ids = (where: string): string[] =>
    shown.flatMap((each) => (each.where === where ? [each.file.fileId] : []));
  if (chat !== 'none' && ids('att').length === 0) {
    harness.say(MessageRole.USER, '👍', { fileIds: ids('old') });
    harness.say(
      MessageRole.ASSISTANT,
      ANSWER,
      ids('made').length > 0 ? { deliveredFileIds: ids('made') } : null,
    );
  }
  const outcome = await harness.send(message, turnIntent, { fileIds: ids('att') });
  return { harness, outcome };
}

/** Which file or text went to which worker, as the table writes it. */
function doneBy({ transform, deliver, generate }: Harness): string[] {
  const sourceOf = (id: string | undefined): string =>
    id === undefined ? 'text' : id.replace('f-', '');
  return [
    ...transform.mock.calls.map(
      ([{ sources, outputFormats }]) =>
        `${sources.map(({ fileId }) => sourceOf(fileId)).join(',')}>${outputFormats.join(',')}`,
    ),
    ...deliver.mock.calls.map(([{ fileId, format }]) => `${sourceOf(fileId)}>${String(format)}`),
    ...generate.mock.calls.map(([{ format }]) => `text>${String(format)}`),
  ].map((call) => call.toLowerCase());
}

/** `ATT1:rotate 90`, `ATT1,ATT2:merge`, `FILE1:email`, `pdf:email`, `find:contract`, `delete:rent`. */
function changeOf(wanted: string): Partial<FileIntent> {
  const at = wanted.indexOf(':');
  const from = wanted.slice(0, at);
  const [name = '', value = ''] = wanted.slice(at + 1).split(' ');
  const sources = /^(?:ATT|FILE)\d/u.test(from) ? from.split(',') : [];
  if (from === 'find' || from === 'delete') {
    const action = from === 'find' ? 'search_files' : 'delete_files';
    return { action, library: { name: [name, value].join(' ').trim() } } as Partial<FileIntent>;
  }
  if (name === 'email') {
    const library = sources.length === 0 ? { library: { kind: from } } : {};
    return {
      action: 'send_file',
      sources,
      destination: 'EMAIL',
      ...library,
    } as Partial<FileIntent>;
  }
  const [first = 0, last = 0] = value.split('-').filter(Boolean).map(Number);
  const [width, height] = value.split('x').map(Number);
  const ranges = [{ from: first, to: last }];
  const ops = new Map<string, object>([
    ['trim', value.endsWith('-') ? { startSec: first } : { startSec: first, endSec: last }],
    ['pages', { ranges }],
    ['drop', { type: 'pages', ranges, drop: true }],
    ['rotate', { degrees: first }],
    ['resize', { width, ...(height === undefined ? {} : { height }) }],
    ['lock', { type: 'password', mode: 'add', passwordRef: 'SECRET_1' }],
    ['merge', {}],
  ]);
  const op = { type: name, ...ops.get(name) };
  return { action: 'edit', sources, outputFormats: ['same'], ops: [op] } as Partial<FileIntent>;
}

const isChange = ([, , wanted]: Row): boolean => wanted.includes(':');

describe.each([...Object.entries(groups), ...Object.entries(edits)])(
  'short messages carried out: %s',
  (group, table) => {
    const rows = table.rows as unknown as Row[];
    const language = TAGS.get(group) ?? group;
    const chats = rows.filter(([, , wanted]) => wanted === 'chat');
    const requests = rows.filter((row) => row[2] !== 'chat' && !isChange(row));

    it.each(chats)('leaves "%s" (%s) to the chat model', async (message, chat) => {
      const { harness, outcome } = await turnOf(message, chat, null);
      expect(outcome.kind).toBe(FileTurnOutcomeKind.NONE);
      expect(madeNothing(harness)).toBe(true);
    });

    it.each(rows.filter(isChange))('changes "%s" (%s) as %s', async (message, chat, wanted) => {
      const intent = { ...changeOf(wanted), language };
      const [sent] = chat.split(' + ');
      const name = sent?.split(':')[1] ?? 'stored.pdf';
      const { harness, outcome } = await turnOf(message, chat, reading(intent), ['stored.pdf']);
      const [, what = ''] = wanted.split(':');
      // Nothing is deleted or sent by the message itself, and no answer is empty or in our own terms.
      expect(harness.library.confirm).not.toHaveBeenCalled();
      expect(outcome.kind).toBe(FileTurnOutcomeKind.REPLY);
      const { metadata, response } = replyOf(outcome);
      expect(response.content).not.toMatch(OUR_OWN_NAMES);
      expect(ARABIC.test(response.content)).toBe(table.reply === 'ar');
      if (what === 'email') {
        const fileId = chat.includes(':') ? 'f-1' : 'stored-1';
        expect(metadata['fileSend']).toStrictEqual({ fileId, channel: 'EMAIL', filename: name });
      } else if (wanted.startsWith('find:')) {
        expect(harness.library.search).toHaveBeenCalledWith('user-1', { query: what });
      } else if (wanted.startsWith('delete:')) {
        expect(harness.library.preview).toHaveBeenCalledWith('user-1', { query: what });
      } else if (what === 'lock') {
        // A password is asked for, or a type that can hold one: the file is not touched yet.
        expect(madeNothing(harness)).toBe(true);
        expect(metadata['fileTurn']).toHaveProperty('pending');
      } else {
        const jobs = harness.transform.mock.calls.map(([job]) => job);
        expect(jobs.flatMap(({ ops }) => ops.map(({ type }) => type))).toContain(
          intent.ops?.[0]?.type,
        );
        const ids = chat.split(' + ').map((_part, index) => `f-${String(index + 1)}`);
        const used = jobs.flatMap(({ sources }) => sources.map(({ fileId }) => fileId));
        expect(ids.every((id) => used.includes(id))).toBe(true);
        expect(response.content).toMatch(/made-\d\.(?:pdf|jpg|png|mp[34]|m4a)/u);
      }
    });

    it.each(requests)('carries out "%s" (%s) as %s', async (message, chat, wanted) => {
      const intent = { ...intentOf(wanted), language };
      const { harness, outcome } = await turnOf(message, chat, reading(intent));
      const latest = [...harness.rows].reverse().find(({ role }) => role === MessageRole.USER);
      expect(latest).toBeDefined();
      expect(table.reply.split('|')).toContain(
        outcome.kind === FileTurnOutcomeKind.WORK
          ? outcome.work.locale
          : fileTurnLocale(language, latest!, harness.rows),
      );
      if (outcome.kind === FileTurnOutcomeKind.REPLY) {
        expect(outcome.reply.response.content).not.toMatch(OUR_OWN_NAMES);
      }
      const [from = '', format = ''] = wanted.split(/[>~]/u);
      if (outcome.kind === FileTurnOutcomeKind.WORK) {
        expect(outcome.work.format.toLowerCase()).toBe(format);
        expect(['new', 'THREAD']).toContain(from);
        return;
      }
      const source = from === 'THREAD' ? 'text' : from.replaceAll(/[A-Z]+/gu, '');
      expect(doneBy(harness)).toStrictEqual([`${source}>${format}`]);
    });
  },
);

describe('a cut of a recording', () => {
  // "قص اول ١٠ ثواني" is said both of what goes and of what stays: the answer shows which it was.
  it.each([
    [{ startSec: 10 }, '0:10–…'],
    [{ startSec: 0, endSec: 90 }, '0:00–1:30'],
    [{ startSec: 3_600.5, endSec: 3_725 }, '1:00:00–1:02:05'],
    [{ endSec: 5 }, '0:00–0:05'],
  ])('says which part is left: %o', async (times, said) => {
    const { outcome } = await turnOf(
      'قص اول ١٠ ثواني',
      'att:clip.mp4',
      reading({
        ...changeOf('ATT1:trim 10-'),
        language: 'ar',
        ops: [{ type: 'trim', ...times }],
      } as never),
    );
    expect(replyOf(outcome).response.content).toContain(`القص الزمني (\u2066${said}\u2069)`);
  });
});

describe('a file made of the last answer', () => {
  it('is named after what was asked for, not after "هاته pdf"', async () => {
    const harness = buildHarness();
    harness.say(MessageRole.USER, 'weekly budget table');
    harness.say(MessageRole.ASSISTANT, ANSWER);
    const intent = { ...intentOf('THREAD>pdf'), language: 'ar' };

    await harness.send('هاته pdf', reading(intent));

    expect(harness.generate.mock.calls[0]?.[0].prompt).toBe('weekly budget table');
  });
});

describe('the language of the answer', () => {
  it.each([
    // Nobody read it: the message's own letters say it.
    ['und', 'هاتها وورد', 'ar'],
    [undefined, 'сделай pdf', 'ru'],
    ['', 'wordにして', 'ja'],
    // A spoken kind of a language the platform has sentences for.
    ['arz', '7awelha word', 'ar'],
    ['ar-Latn', '7awelha word', 'ar'],
    ['prs', 'ورد کن', 'fa'],
    ['yue-Hant', '轉做word', 'zh'],
    ['pt-BR', 'manda em pdf', 'pt'],
    // A language without sentences: English, never the nearest one by its letters.
    ['ur', 'اسے ورڈ میں دو', 'en'],
    ['uk', 'зроби word', 'en'],
  ])('answers %s for "%s" in %s', (language, message, expected) => {
    const harness = buildHarness();
    const latest = harness.say(MessageRole.USER, message);
    expect(fileTurnLocale(language, latest, [latest])).toBe(expected);
  });
});
