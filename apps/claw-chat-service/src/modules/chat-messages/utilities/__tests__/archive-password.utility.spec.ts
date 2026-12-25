// Reading a password out of a message (ADR-312). Every password here is made up.

import {
  findClearPasswords,
  findPasswordCandidates,
  maskPasswords,
  redactArchivePasswords,
  wholeMessageCandidate,
} from '../archive-password.utility';
import { resolveRoutingContent } from '../attachment-only-turn.utility';
import { startCpuTimer } from '../../../../__tests__/support/cpu-time.helper';

describe('findPasswordCandidates', () => {
  it.each([
    ['the password is Made#up77', 'Made#up77'],
    ['extract all inside, new .zip with password (Zx@q9912)', 'Zx@q9912'],
    ['here is the password, extract it: Tulip_2024', 'Tulip_2024'],
    ['password: secretword', 'secretword'],
    ['the password for the file is "open sesame 9"', 'open sesame 9'],
    ['pwd=Abc123xyz', 'Abc123xyz'],
    ['كلمة السر هي Qamar#55', 'Qamar#55'],
    ['الباسورد Nile2030!', 'Nile2030!'],
    ['كلمة المرور: زهرة', 'زهرة'],
    ['contraseña: girasol', 'girasol'],
    ['le mot de passe est Lune-88', 'Lune-88'],
    ['密码是 Abc12345', 'Abc12345'],
    ['пароль `Vesna_1`', 'Vesna_1'],
    ['Kite$4477 is the password', 'Kite$4477'],
    ['zip it with password sunshine', 'sunshine'],
  ])('reads %s', (message, password) => {
    expect(findPasswordCandidates(message)).toContain(password);
  });

  it('keeps a trailing mark, and also the word as typed', () => {
    expect(findPasswordCandidates('password: Wave!2025.')).toEqual(
      expect.arrayContaining(['Wave!2025', 'Wave!2025.']),
    );
  });

  it.each([
    'make it .zip',
    'now export the files from the 7z and compress them in .zip',
    'what is inside report-2025.7z?',
    'it is password protected, the password is wrong',
    'open https://example.test/a1b2c3 and write to a@b.example',
    'use AES-256 and utf-8 for the mp4',
  ])('finds none in %s', (message) => {
    expect(findPasswordCandidates(message)).toEqual([]);
  });

  // The review's examples: an ordinary word is never a password.
  it.each([
    'fix utf8mb4 in user_id2, run python3 on Windows11',
    'the password validation is broken. Fix the validation',
    'Why does my reset password email never arrive?',
    'make it a zip for Windows11',
    'zip them so my iPhone15 can read them',
    'the password field has 8 characters',
    'the password is stored in plain text',
  ])('takes no word of %s', (message) => {
    expect(findPasswordCandidates(message)).toEqual([]);
    expect(resolveRoutingContent(message, { fileIds: ['f1'] })).toBe(message);
  });

  it.each(['make a zip with a password of your choice', 'make a zip with password Blue Sky 2024'])(
    'never guesses a new password from %s',
    (message) => {
      expect(findClearPasswords(message)).toEqual([]);
    },
  );

  it('hides the whole of an unquoted password of several words', () => {
    for (const message of ['the password is Summer 2024!', 'password Blue Sky 2024']) {
      const hidden = redactArchivePasswords(message);

      expect(hidden).not.toContain('2024');
      expect(hidden).not.toContain('Summer');
      expect(hidden).not.toContain('Sky');
    }
  });

  it('keeps a bare reply to the password question from the router', () => {
    const content = resolveRoutingContent('MyS3cret!', { answersArchivePassword: true });

    expect(content).toBe('SECRET_1');
    expect(resolveRoutingContent('MyS3cret!', undefined)).toBe('MyS3cret!');
  });

  it('takes a one-word reply as the password', () => {
    expect(wholeMessageCandidate('  harbour  ')).toEqual(['harbour']);
    expect(wholeMessageCandidate('try harbour please')).toEqual([]);
    expect(wholeMessageCandidate('Summer 2024!')).toContain('Summer 2024!');
    expect(wholeMessageCandidate('thanks')).toEqual([]);
  });
});

describe('masking and redaction', () => {
  it('numbers each password by its place in the list', () => {
    expect(maskPasswords('old Aa#11111 new Bb#22222', ['Aa#11111', 'Bb#22222'])).toBe(
      'old SECRET_1 new SECRET_2',
    );
  });

  it('takes the password out of a request about a file', () => {
    expect(redactArchivePasswords('unzip with password Made#up77', false)).toBe(
      'unzip with password [password hidden]',
    );
    expect(redactArchivePasswords('here, password: Made#up77', true)).not.toContain('Made#up77');
  });

  it('hides a mixed word in any message about passwords, but sets nothing from it', () => {
    const question = 'is Made#up77 a strong password?';

    expect(redactArchivePasswords(question)).toBe('is [password hidden] a strong password?');
    expect(findClearPasswords(question)).toEqual([]);
  });

  it('keeps the password from the router', () => {
    const content = resolveRoutingContent('zip it, password Made#up77', { fileIds: ['f1'] });

    expect(content).toBe('zip it, password SECRET_1');
  });
});

describe('talk and code around the word password', () => {
  it.each([
    'the password is incorrect',
    'the password is expired',
    'the password is unknown',
    'the password is invalid',
    'the password is case sensitive',
    'password (optional)',
    'password: string;',
    'password: "",',
    'password = getPassword()',
    'const password = req.body.password;',
    'password: this.form.value',
  ])('reads no password in "%s"', (text) => {
    expect(findPasswordCandidates(text)).toEqual([]);
  });

  it('takes a Japanese sentence ending off the value', () => {
    expect(findClearPasswords('パスワードはMade#up77です')[0]).toBe('Made#up77');
  });
});

describe('a hostile message', () => {
  it.each([
    ['one long word before the label', `${'a'.repeat(120_000)} password`],
    ['the label repeated', 'password '.repeat(12_000)],
    ['a long run of punctuation', `password ${'.'.repeat(120_000)}x`],
  ])('is read quickly: %s', (_name, text) => {
    const cpu = startCpuTimer();
    redactArchivePasswords(text, true);

    expect(cpu()).toBeLessThan(2500);
  });
});

describe('a reply that is itself a label word', () => {
  it.each(['password', 'secret', 'Password123'])('takes "%s" as the answer', (reply) => {
    expect(wholeMessageCandidate(reply)).toContain(reply);
  });

  it.each(['password?', 'the password', 'no password'])('takes nothing from "%s"', (reply) => {
    expect(wholeMessageCandidate(reply)).toEqual([]);
  });

  it('reads a labelled one-word reply by its label', () => {
    expect(wholeMessageCandidate('pwd=Made#up77')).toEqual([]);
    expect(findClearPasswords('pwd=Made#up77')).toContain('Made#up77');
  });
});
