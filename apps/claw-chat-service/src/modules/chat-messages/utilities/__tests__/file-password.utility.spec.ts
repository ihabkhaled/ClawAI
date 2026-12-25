// Passwords of any file, in every language (security review 2 and 3). Every password is made up.

import { describe, expect, it } from 'vitest';

import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { PasswordPurpose } from '../../enums/password-purpose.enum';
import { redactArchiveHistory } from '../archive-history.utility';
import { readPasswords, redactArchivePasswords } from '../archive-password.utility';
import { passwordPurposes, printedPasswords } from '../password-purpose.utility';
import { startCpuTimer } from '../../../../__tests__/support/cpu-time.helper';

const { LOCK, OPEN, PRINTED } = PasswordPurpose;
const user = (content: string): ChatMessage =>
  ({ role: MessageRole.USER, content, metadata: null }) as unknown as ChatMessage;
const history = (...contents: string[]): string =>
  redactArchiveHistory(contents.map((content) => user(content)))
    .map((message) => message.content)
    .join(' | ');

describe('a password given for a file', () => {
  it.each([
    // The review's six.
    ['put password 4821 on this pdf', '4821'],
    ['protect my pdf with password summer', 'summer'],
    ['اقفل ملف الـ PDF ده بباسورد نور', 'نور'],
    [
      'Write a one-page rental contract as a PDF and protect it with the password Tiger#2024',
      'Tiger#2024',
    ],
    ['unlock https://example.com/a.pdf the password is Abc#1234', 'Abc#1234'],
    ['lock this file with password Tiger#2024', 'Tiger#2024'],
    // Short numbers, plain words, no label, the value first.
    ['lock this pdf password 4821', '4821'],
    ['lock this pdf password summer', 'summer'],
    ['lock it with 4821', '4821'],
    ['lock report.pdf with 4821 please', '4821'],
    ['protect this pdf with summer2024', 'summer2024'],
    ['encrypt it using Made#up77 and send it', 'Made#up77'],
    ['lock the excel with code 7351', '7351'],
    ['add a password to this pdf: 4821', '4821'],
    ['set a password for this file, 4821', '4821'],
    ['put password summer on this word file', 'summer'],
    ['use 4821 as the password for this pdf', '4821'],
    ['use summer as the password for this pdf', 'summer'],
    ['4821 is the password of the docx', '4821'],
    ['make a pdf with password 007', '007'],
    ['lock this pdf, pass 4821', '4821'],
    ['protect the sheet with the password "blue sky"', 'blue sky'],
    ['lock it with "blue sky"', 'blue sky'],
    // Arabic.
    ['حط باسورد 4821 على الملف', '4821'],
    ['احمي الملف بكلمة سر 4821', '4821'],
    ['اقفله بـ 4821', '4821'],
    ['اقفل الملف ب4821', '4821'],
    ['شفر ملف الاكسل بكلمة السر قمر وابعته', 'قمر'],
    ['افتح ملف الـ PDF كلمة السر 9911', '9911'],
    // The other languages.
    ['schütze dieses PDF mit dem Passwort sommer', 'sommer'],
    ['sperre die Datei mit 4821', '4821'],
    ['protege este pdf con la contraseña verano', 'verano'],
    ['pon la contraseña 4821 en este archivo', '4821'],
    ['این فایل را با رمز 4821 قفل کن', '4821'],
    ['protège ce fichier avec le mot de passe soleil', 'soleil'],
    ['mets le mot de passe 4821 sur ce pdf', '4821'],
    ['इस पीडीएफ को पासवर्ड 4821 से लॉक करो', '4821'],
    ['proteggi questo file con la password estate', 'estate'],
    ['このPDFをパスワード4821で保護して', '4821'],
    ['このファイルを4821でロックして', '4821'],
    ['proteja este arquivo com a senha verao', 'verao'],
    ['защити этот файл паролем лето', 'лето'],
    ['поставь пароль 4821 на файл', '4821'],
    ['ล็อกไฟล์นี้ด้วยรหัสผ่าน 4821', '4821'],
    ['把这个PDF加上密码4821', '4821'],
    ['用4821加密这个文件', '4821'],
    ['密码是4821，打开这个文件', '4821'],
  ])('%s', (message, password) => {
    expect(readPasswords(message).clear).toContain(password);
    expect(redactArchivePasswords(message)).not.toContain(password);
    expect(history(message, 'and now a joke')).not.toContain(password);
    expect(printedPasswords(message)).toEqual([]);
  });

  it.each([
    'lock this pdf, password: correct horse battery staple',
    'protect the docx with password purple monkey dishwasher',
    'lock it with sunshine',
  ])('is hidden, and too unsure to be set, in "%s"', (message) => {
    const hidden = redactArchivePasswords(message);

    expect(readPasswords(message).clear).toEqual([]);
    expect(hidden).toContain('[password hidden]');
    expect(hidden).not.toMatch(/horse|staple|monkey|dishwasher|sunshine/u);
    expect(history(message)).not.toMatch(/horse|staple|monkey|dishwasher|sunshine/u);
  });

  it.each([
    'correct horse battery staple',
    'purple monkey dishwasher',
    'قمر شمس نجوم',
    'leise blaue Wolke',
  ])('is hidden in the reply to our question: "%s"', (reply) => {
    expect(readPasswords(reply, true)).toMatchObject({ clear: [] });
    expect(redactArchivePasswords(reply, true)).toBe('[password hidden]');
  });
});

describe('words that are no password', () => {
  it.each([
    'write a pdf about password safety',
    'make a word document with password tips',
    'add a password policy section to this docx',
    'add password tips to this pdf',
    'protect this pdf with a watermark',
    'protect the pdf with a password',
    'put a password on this pdf',
    'lock this file please',
    'encrypt this file with aes256',
    'open the pdf with 150% zoom',
    'open it with Word',
    'make a pdf from the file about lock picking in 2024',
    'convert this pdf to word',
    'the file is password protected',
    'حط باسورد على الملف',
    'اعمل pdf عن امان كلمة السر',
    'احمد بعت الملف',
    'fais un pdf sur la sécurité des mots de passe',
    '给这个文件加密码',
    'このファイルにパスワードをつけて',
    'поставь пароль на файл',
  ])('nothing is read in "%s"', (message) => {
    expect(readPasswords(message).hidden).toEqual([]);
  });

  it.each([
    'forget it, just make it blue',
    'can you make it a word file',
    'مش عايز باسورد خلاص',
    'never mind that',
  ])('the reply "%s" is talk', (reply) => {
    expect(readPasswords(reply, true).hidden).toEqual([]);
  });
});

describe('what a password is for', () => {
  it.each([
    ['make a pdf sign for the cafe: wifi password is Guest2024', 'Guest2024', PRINTED],
    ['make a wifi sign with password Guest2024', 'Guest2024', PRINTED],
    ['make pdf\nWifi name: Home\nWifi password: hunter2023\nGate code 5512', 'hunter2023', PRINTED],
    ['make pdf\nSSID: Home\nPassword: hunter2023', 'hunter2023', PRINTED],
    ['a word file with Username: ali, password: hunter2023', 'hunter2023', PRINTED],
    ['اعمل يافطة pdf للواي فاي الباسورد Guest2024', 'Guest2024', PRINTED],
    ['做一张PDF：无线网络密码是Guest2024', 'Guest2024', PRINTED],
    ['Плакат pdf: вай-фай, пароль Guest2024', 'Guest2024', PRINTED],
    ['lock the wifi sheet pdf with password Guest2024', 'Guest2024', LOCK],
    ['make a pdf with password 4821', '4821', LOCK],
    ['open this pdf, password 4821', '4821', OPEN],
    ['unlock it, the password is Made#up77', 'Made#up77', OPEN],
  ])('%s', (message, value, purpose) => {
    expect(passwordPurposes(message).get(value)).toBe(purpose);
  });

  it('tells two passwords of one message apart', () => {
    const message = 'make a wifi sign pdf, password Guest2024, and lock it with password Tiger#77';

    expect(printedPasswords(message)).toContain('Guest2024');
    expect(passwordPurposes(message).get('Tiger#77')).toBe(LOCK);
    expect(history(message)).toContain('Guest2024');
    expect(history(message)).not.toContain('Tiger#77');
  });

  it('a value used for both stays secret', () => {
    const message = 'wifi password is Guest2024. lock the pdf with password Guest2024';

    expect(history(message)).not.toContain('Guest2024');
  });
});

describe('a chat with no file in it', () => {
  it.each([
    'is the password Abc#12345 strong?',
    'my router keeps dropping, any idea? the password works',
    'explain bcrypt to me',
  ])('is left as written: "%s"', (message) => {
    expect(history(message)).toBe(message);
  });
});

describe('a hostile message about a file', () => {
  it.each([
    ['lock repeated', 'lock '.repeat(20_000)],
    ['lock with repeated', 'lock this pdf with '.repeat(8_000)],
    ['labels repeated', 'pdf password lock '.repeat(6_000)],
    ['a long line', `lock ${'a'.repeat(100_000)} with password ${'b '.repeat(20_000)}`],
    ['ascii before a verb', `${'x'.repeat(100_000)}で保護`],
    ['用 repeated', '用'.repeat(50_000)],
  ])('is read quickly: %s', (_name, text) => {
    const cpu = startCpuTimer();
    redactArchivePasswords(text, true);
    history(text);

    expect(cpu()).toBeLessThan(3_000);
  });
});
