import { ArchiveResultCode } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import type { ArchiveOperationResponse } from '../../types/archive-turn.types';
import type { ConfirmationLocale } from '../../types/save-to-context.types';
import { archiveReplyLocale, buildArchiveReply } from '../archive-reply.utility';

// An archive reply follows the language the user wrote in, like every other file reply, in all 13
// languages (rule 20). The passwords here are made up; none may ever come back in a reply.
const SCRIPT: Record<ConfirmationLocale, RegExp> = {
  ar: /\p{Script=Arabic}/u,
  fa: /\p{Script=Arabic}/u,
  hi: /\p{Script=Devanagari}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}]/u,
  ru: /\p{Script=Cyrillic}/u,
  th: /\p{Script=Thai}/u,
  zh: /\p{Script=Han}/u,
  de: /\S/u,
  en: /\S/u,
  es: /\S/u,
  fr: /\S/u,
  it: /\S/u,
  pt: /\S/u,
};
const LOCALES = Object.keys(SCRIPT) as ConfirmationLocale[];
const SOURCE = 'Q3-reports.7z';
const BASE: ArchiveOperationResponse = {
  code: ArchiveResultCode.FAILED,
  sourceFilename: SOURCE,
  fileCount: 2,
  skippedCount: 0,
  skipped: [],
  sourcePasswordIndex: null,
  sourceLocked: true,
};
const say = (result: Partial<ArchiveOperationResponse>, locale: ConfirmationLocale): string =>
  buildArchiveReply({ ...BASE, ...result }, SOURCE, 5, false, locale).response.content;

const user = (content: string): ChatMessage =>
  ({ role: MessageRole.USER, content, metadata: null }) as unknown as ChatMessage;
const assistant = (content: string): ChatMessage =>
  ({ role: MessageRole.ASSISTANT, content, metadata: null }) as unknown as ChatMessage;

describe('every archive result, in every language', () => {
  const codes = Object.values(ArchiveResultCode).filter(
    (code) => code !== ArchiveResultCode.DELIVERED,
  );

  it.each(LOCALES)('%s: each result has a sentence with nothing left unfilled', (locale) => {
    for (const code of codes) {
      const text = say({ code }, locale);
      expect(text, code).not.toMatch(/[{}]/u);
      expect(text, code).toMatch(SCRIPT[locale]);
    }
    const delivered = say(
      {
        code: ArchiveResultCode.DELIVERED,
        output: { fileId: 'a', filename: 'orders.csv', sizeBytes: 3, encrypted: false },
      },
      locale,
    );
    expect(delivered).toContain('orders.csv');
    expect(delivered).not.toMatch(/[{}]/u);
  });

  it.each(LOCALES.filter((locale) => locale !== 'en'))(
    '%s: no result is left in English',
    (locale) => {
      for (const code of codes) {
        expect(say({ code }, locale), code).not.toBe(say({ code }, 'en'));
      }
    },
  );

  it.each([
    ArchiveResultCode.PASSWORD_REQUIRED,
    ArchiveResultCode.WRONG_PASSWORD,
    ArchiveResultCode.STILL_PROCESSING,
    ArchiveResultCode.SCANNER_UNAVAILABLE,
    ArchiveResultCode.REFUSED,
    ArchiveResultCode.FAILED,
  ])('%s names the archive it is about', (code) => {
    for (const locale of LOCALES) {
      expect(say({ code }, locale)).toContain(SOURCE);
    }
  });

  it('keeps the English texts as they were', () => {
    expect(say({ code: ArchiveResultCode.PASSWORD_REQUIRED }, 'en')).toBe(
      `${SOURCE} is password-protected. Send me its password and I will open it. No file was made yet.`,
    );
    expect(say({ code: ArchiveResultCode.FAILED, reasonCode: 'BOOM' }, 'en')).toBe(
      `Working on ${SOURCE} failed (BOOM). No file was made. Try again.`,
    );
  });

  it('says the files that were left out, in the language', () => {
    const text = say(
      {
        code: ArchiveResultCode.NOTHING_TO_PACK,
        skippedCount: 1,
        skipped: [{ path: 'a.exe', status: 'REFUSED' }],
      } as never,
      'ar',
    );
    expect(text).toContain('a.exe');
    expect(text).toMatch(/\p{Script=Arabic}/u);
  });

  it('says a copy with no password, in the language', () => {
    const made = buildArchiveReply(
      {
        ...BASE,
        code: ArchiveResultCode.DELIVERED,
        output: { fileId: 'a', filename: 'x.zip', sizeBytes: 1, encrypted: false },
      },
      SOURCE,
      5,
      true,
      'fr',
    );
    expect(made.response.content).toMatch(/mot de passe/iu);
    expect(made.metadata).toMatchObject({ archiveResult: { lostLock: true } });
  });
});

describe('an account that may not work on its archives', () => {
  const barred = (locale: ConfirmationLocale) => say({ reasonCode: 'FILES_NOT_ALLOWED' }, locale);
  const unread = (locale: ConfirmationLocale) => say({ reasonCode: 'PERMISSIONS_UNREAD' }, locale);

  it('is told in plain words that the account cannot use files, not "try again"', () => {
    expect(barred('en')).toBe('Your account is not allowed to use files. No file was made.');
    expect(barred('en')).not.toMatch(/failed|try again|FILES_NOT_ALLOWED/iu);
  });

  it('is told our own trouble is ours, and to try again in a moment', () => {
    expect(unread('en')).toMatch(/try again in a moment/iu);
    expect(unread('en')).toMatch(/could not check your plan/iu);
    expect(unread('en')).not.toMatch(/PERMISSIONS_UNREAD|failed/u);
  });

  it.each(LOCALES)('%s: both have a text of their own, in the language', (locale) => {
    const plain = say({ reasonCode: undefined }, locale);
    expect(barred(locale)).not.toBe(plain);
    expect(unread(locale)).not.toBe(plain);
    expect(barred(locale)).not.toBe(unread(locale));
    expect(barred(locale)).toMatch(SCRIPT[locale]);
    expect(unread(locale)).toMatch(SCRIPT[locale]);
    expect(`${barred(locale)}${unread(locale)}`).not.toMatch(
      /FILES_NOT_ALLOWED|PERMISSIONS_UNREAD/u,
    );
  });

  it('still says the reason code for any other failure', () => {
    expect(say({ reasonCode: 'SOMETHING' }, 'en')).toContain('(SOMETHING)');
  });
});

describe('the language of an archive turn', () => {
  const PASSWORD = 'Made#up77';

  it.each([
    ['فك ضغط الملف ده', 'ar'],
    ['فكلي الملف ده يا باشا', 'ar'],
    ['extrais les fichiers de cette archive, le mot de passe est le suivant', 'fr'],
    ['extrae los archivos, la contraseña es esta', 'es'],
    ['extract the files from this zip', 'en'],
    ['распакуй архив', 'ru'],
    ['解压这个文件', 'zh'],
  ] as const)('%s is answered in %s', (message, locale) => {
    expect(archiveReplyLocale([user(message)], [])).toBe(locale);
  });

  it('never reads a password as a word: a reply that is only one keeps the chat language', () => {
    const messages = [user('فك ضغط الملف'), assistant('...'), user(PASSWORD)];

    expect(archiveReplyLocale(messages, [PASSWORD])).toBe('ar');
  });

  it('a password inside a sentence does not change its language', () => {
    expect(archiveReplyLocale([user(`فك الضغط، كلمة السر ${PASSWORD}`)], [PASSWORD])).toBe('ar');
  });

  it.each([
    ['fr', 'fr'],
    ['pt-BR', 'pt'],
    ['AR', 'ar'],
    ['nl', 'en'],
  ])('uses the language routing read, %s, for a message with words', (read, locale) => {
    expect(archiveReplyLocale([user('please do it')], [], read)).toBe(locale);
  });

  it('ignores the routed language for a message that is only a password', () => {
    const messages = [user('فك ضغط الملف'), assistant('...'), user(PASSWORD)];

    expect(archiveReplyLocale(messages, [PASSWORD], 'en')).toBe('ar');
  });

  it('is English when nobody wrote a word', () => {
    expect(archiveReplyLocale([user(PASSWORD)], [PASSWORD])).toBe('en');
    expect(archiveReplyLocale([], [])).toBe('en');
  });
});
