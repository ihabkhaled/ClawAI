// Tiny messages that hand a password over with no word for it, or right at the end. All made up.

import { readPasswords, redactArchivePasswords } from '../archive-password.utility';

describe('a password in a tiny message', () => {
  it.each([
    ['unzip Tiger#2024', 'Tiger#2024'],
    // Once held to be no password: he was asked for what he had just typed, and a model had read it.
    ['unzip this, Kite$4477', 'Kite$4477'],
    ['fok el zip Tiger#2024', 'Tiger#2024'],
    ['unlock it Door#55', 'Door#55'],
    ['lock Key#90', 'Key#90'],
    ['فك الضغط Tiger#2024', 'Tiger#2024'],
    ['اقفله Key#90', 'Key#90'],
  ])('is tried and never shown, but not sure enough to lock a file: %s', (text, secret) => {
    const { clear, hidden } = readPasswords(text);
    expect(hidden).toContain(secret);
    expect(clear).toEqual([]);
    expect(redactArchivePasswords(text)).not.toContain(secret);
  });

  it.each(['make the password 9999', 'el password 4821', 'خلي الباسورد 9999', 'غير الباسورد 9999'])(
    'is the number that ends it: %s',
    (text) => {
      expect(readPasswords(text).clear).toEqual([text.split(' ').at(-1)]);
    },
  );

  it.each([
    'password protect it',
    'password protect this pdf',
    'password protect',
    'can you password lock the file',
    'حط باسورد عالملف',
    'حط باسورد بالملف',
    'حط باسورد عهالملف',
    'اعمل باسورد للمستند',
    'اعمل باسورد للملفات',
    'حط باسورد عالوورد',
    'حط باسورد للفايل',
    'حط باسورد لل pdf',
  ])('is never the words that say what to lock: %s', (text) => {
    const { clear, hidden } = readPasswords(text);
    expect([...clear, ...hidden]).toEqual([]);
  });

  it.each([
    ['حط باسورد عالملف نور77', 'نور77'],
    ['حط باسورد عالملف: Nile#7', 'Nile#7'],
    ['password protect it with Nile#7', 'Nile#7'],
  ])('is still read after those words: %s', (text, secret) => {
    expect(readPasswords(text).clear).toContain(secret);
  });

  it.each([
    'what does unzip do with report#3final.txt',
    'fix issue#123 please',
    'open user1@mail.com',
    'zip ~/v2.0 https://x.com/a#b1',
    'the password 8 characters rule',
    'write about the zip format of 7-Zip v24.09 and how the app team in our office uses build#1234',
  ])('is not seen where there is none: %s', (text) => {
    expect(readPasswords(text).hidden).toEqual([]);
  });
});
