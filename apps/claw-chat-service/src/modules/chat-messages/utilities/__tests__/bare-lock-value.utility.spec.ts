// A password given beside a lock verb with no word for it. Every value here is made up.

import { resolveRoutingContent, routedSecrets } from '../attachment-only-turn.utility';
import { passwordPurposes } from '../password-purpose.utility';
import { readPasswords, redactArchivePasswords } from '../archive-password.utility';
import { startCpuTimer } from '../../../../__tests__/support/cpu-time.helper';

describe('a password beside a lock verb, with no word for it', () => {
  it.each([
    ['merge these and lock with abc 123', 'abc 123'],
    ['set power to 700 and lock with xl-91', 'xl-91'],
    ['change the rent to 4,800, lock with mm-12', 'mm-12'],
    ['change the tenant to Delta Foods, DRAFT watermark, pdf locked with dd-44', 'dd-44'],
    ['غير اسم المستأجر الى Delta Foods واعمله pdf مقفول 3131', '3131'],
    ['lock it with blue dog 2024 and send it as pdf', 'blue dog 2024'],
    ['merge them into one pdf and lock it with inv-900', 'inv-900'],
    ['now lock it, 6161', '6161'],
    ['lock it: tr404', 'tr404'],
    ['make it pdf and lock it (7788)', '7788'],
    ['حولهم pdf واقفلهم 2468', '2468'],
    ['اقفل الملف ده 7788', '7788'],
    ['sperre es, 6161', '6161'],
    ['bloquéalo, 6161 y pásalo a pdf', '6161'],
    ['verrouille-le, 6161', '6161'],
  ])('locks with it: %s', (text, secret) => {
    expect(readPasswords(text).clear).toContain(secret);
    expect(redactArchivePasswords(text)).not.toContain(secret);
  });

  it.each([
    ['unlock it (open-77) and make it word', 'open-77'],
    ['change its password to new-88, the old one is open-77', 'open-77'],
    ['غير الباسورد لـ new-88 القديم هو open-77', 'open-77'],
    ['put a new password on this pdf, new-88. the current password is open-77', 'open-77'],
  ])('opens with it: %s', (text, secret) => {
    expect(readPasswords(text).hidden).toContain(secret);
    expect(redactArchivePasswords(text)).not.toContain(secret);
  });

  it('knows the old password from the new one', () => {
    const text = 'change its password to new-88, the old one is open-77';
    expect(readPasswords(text).clear).toContain('new-88');
    expect(readPasswords(text).clear).not.toContain('open-77');
    expect(passwordPurposes(text).get('open-77')).toBeDefined();
  });

  it.each([
    'lock picking in 2024',
    'how do I lock a door, 24 hours a day?',
    'write about padlocks that protect 500 bikes',
    'open the 2024 report',
    'open it, 300 rows are enough',
    'the old one is version2 of the app',
    'lock the first 100 rows',
    'protect this page with 3 columns',
    'lock it with version2.docx',
    'how do you lock it, 3 times?',
    'protect my skin with SPF 50',
    'open page 404',
  ])('sees none where there is none: %s', (text) => {
    expect(readPasswords(text).hidden).toEqual([]);
  });

  it('never locks with the name of a cipher', () => {
    expect(readPasswords('encrypt it with sha3-256').clear).toEqual([]);
  });

  it.each([
    ['lock it with password new-88, and send it', 'new-88'],
    ['lock this pdf with password Tiger#77.', 'Tiger#77'],
    ['now lock it, 6161, and zip it', '6161'],
  ])('leaves the comma of the sentence out of the password: %s', (text, secret) => {
    const [first = ''] = routedSecrets(text, {});
    expect(first).toBe(secret);
    expect(resolveRoutingContent(text, {})).toContain('SECRET_1');
    expect(resolveRoutingContent(text, {})).not.toContain('SECRET_2');
  });

  it.each([
    [
      'the same words',
      `lock it ${'it, '.repeat(20_000)}the old one is ${'old password '.repeat(5_000)}`,
    ],
    ['blanks after the words', `zip, old${'\t'.repeat(99_000)}x`],
    ['blanks after "is"', `zip, the old one is${' '.repeat(99_000)}`],
    ['quotes', `lock it with a${'"'.repeat(99_000)}x`],
  ])('reads a hostile message in no time: %s', (_name, text) => {
    const cpu = startCpuTimer();
    readPasswords(text);
    expect(cpu()).toBeLessThan(3_000);
  });

  it('reads the old password after a few blanks', () => {
    expect(routedSecrets('lock it with Sun#42, the old one  is   Rain#17', {})).toContain(
      'Rain#17',
    );
  });
});
