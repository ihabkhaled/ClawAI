// Whole messages as users write them (ADR-312). Every password here is made up.

import { ArchiveResultCode } from '@claw/shared-types';
import { ArchiveTurnAction } from '../../../../common/enums';
import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { redactArchiveHistory } from '../archive-history.utility';
import { readPasswords, redactArchivePasswords } from '../archive-password.utility';
import { fallbackArchivePlan } from '../archive-planner.utility';

const SECRET = 'Z905@m31846';

const FIRST_MESSAGE = `unzip this file please The 7zip archive is password-protected. here it is ${SECRET}`;
const ARABIC_MESSAGE = `الأرشيف محمي بكلمة مرور. اهي ${SECRET}`;

const REPLIES = [
  `${SECRET} extract it`,
  `try ${SECRET}`,
  `use ${SECRET}`,
  `here you go: ${SECRET}`,
  `sure, ${SECRET}`,
  `الملف محمي بكلمة سر وهي ${SECRET}`,
];

const user = (content: string, fileIds?: string[]): ChatMessage =>
  ({
    role: MessageRole.USER,
    content,
    metadata: fileIds === undefined ? null : { fileIds },
  }) as unknown as ChatMessage;
const asked = {
  role: MessageRole.ASSISTANT,
  content: 'Send me its password.',
  metadata: { archiveResult: { code: ArchiveResultCode.PASSWORD_REQUIRED } },
} as unknown as ChatMessage;
const said = (messages: ChatMessage[]): string[] =>
  redactArchiveHistory(messages).map((message) => message.content);

describe('a password written in a sentence', () => {
  it.each([FIRST_MESSAGE, ARABIC_MESSAGE])('is read and hidden in "%s"', (message) => {
    expect(readPasswords(message).hidden).toContain(SECRET);
    expect(redactArchivePasswords(message)).not.toContain(SECRET);
    expect(said([user(message, ['f1']), user(`again ${SECRET}`)]).join()).not.toContain(SECRET);
  });

  it.each([FIRST_MESSAGE, ARABIC_MESSAGE])(
    'never becomes a new password by shape: %s',
    (message) => {
      expect(readPasswords(message).clear).toEqual([]);
    },
  );

  it.each(REPLIES)('is read and hidden in the reply "%s"', (reply) => {
    expect(readPasswords(reply, true).hidden).toContain(SECRET);
    expect(redactArchivePasswords(reply, true)).not.toContain(SECRET);
    expect(said([user('open it', ['f1']), asked, user(reply)]).join()).not.toContain(SECRET);
  });

  it.each(['try hunter22', 'maybe it is hunter22 or not'])(
    'tries letters and digits from the reply "%s"',
    (reply) => {
      expect(readPasswords(reply, true).hidden).toContain('hunter22');
    },
  );

  it.each(['تمام', 'نعم', 'continue', 'كلمة السر غلط'])(
    'tries nothing from the reply "%s"',
    (reply) => {
      expect(readPasswords(reply, true).hidden).toEqual([]);
    },
  );
});

describe('plain words near the word password', () => {
  it.each([
    'the form has name, password, age',
    'add password confirmation to the signup',
    'the fields are: user, password, port',
  ])('are left alone in "%s" and everywhere else', (message) => {
    const history = [
      user(message, ['f1']),
      user('the page exports the message, its usage, a report and the confirmation'),
    ];

    expect(readPasswords(message).hidden).toEqual([]);
    expect(said(history)).toEqual(history.map((entry) => entry.content));
  });

  it('hides a plain word only in the message that gave it, and only as a whole word', () => {
    const history = [
      user('zip it with password port', ['f1']),
      user('export the report to the port'),
    ];

    expect(said(history)).toEqual([
      'zip it with password [password hidden]',
      'export the report to the port',
    ]);
  });

  it('replaces a confirmed password as a whole word, never inside another', () => {
    const history = [
      user('open it', ['f1']),
      asked,
      user('port'),
      user('export the report to the port'),
    ];

    expect(said(history).at(-1)).toBe('export the report to the [password hidden]');
  });
});

describe('the previous review', () => {
  it.each([
    'fix utf8mb4 in user_id2, run python3 on Windows11',
    'the password validation is broken. Fix the validation',
    'Why does my reset password email never arrive?',
    'make it a zip for Windows11',
    'zip them so my iPhone15 can read them',
    'zip it with a password of your choice',
  ])('still reads nothing in "%s"', (message) => {
    expect(readPasswords(message).hidden).toEqual([]);
  });
});

describe('the fallback plan and "password-protected"', () => {
  it.each([FIRST_MESSAGE, `unzip with password ${SECRET}`, `فك الضغط ${ARABIC_MESSAGE}`])(
    'describes the source, not the output: %s',
    (message) => {
      expect(fallbackArchivePlan(message, true, 1, 1)).toEqual({
        action: ArchiveTurnAction.EXTRACT,
        newPassword: { kind: 'NONE' },
      });
    },
  );

  it.each([
    'make it a password protected zip',
    'zip it, password protected',
    'convert it into a password-protected zip',
  ])('asks to protect the output: %s', (message) => {
    expect(fallbackArchivePlan(message, true, 0, 0)).toMatchObject({
      action: ArchiveTurnAction.REPACKAGE,
      newPassword: { kind: 'UNSPECIFIED' },
    });
  });
});

describe('a new password handed over in a request', () => {
  it.each(['zip it and add password sunshine', 'zip it, and password sunshine'])(
    'is read in "%s"',
    (message) => {
      expect(readPasswords(message).clear).toEqual(['sunshine']);
    },
  );
});

describe('the third review: technical terms in messages about passwords', () => {
  it.each([
    'how do I reset the password on an iPhone-15',
    'explain the OAuth2.0 password grant',
    'why does the password check in user_id2 fail on python3.11?',
    'our password policy must follow ISO-27001, summarise it',
    'ظهر لي رمز الخطأ ERR-500 ماذا يعني',
    'add the password column to the users table',
    'add password support.',
    'zip it and add password column to the export',
  ])('leaves "%s" as written and reads no password', (message) => {
    expect(readPasswords(message)).toEqual({ clear: [], hidden: [], kept: [] });
    expect(redactArchivePasswords(message)).toBe(message);
    expect(said([user(message, ['f1'])])).toEqual([message]);
  });
});

describe('a plain word after "password"', () => {
  it.each([
    ['password sunshine', true],
    ['the password is sunshine', false],
    ['password: sunshine', false],
    ['zip it with password sunshine', false],
    ['unzip with password sunshine.', false],
  ])('is read from "%s"', (message, answersQuestion) => {
    expect(readPasswords(message, answersQuestion).clear).toContain('sunshine');
  });
});

describe('the short labels "pass" and "pw"', () => {
  it.each(['unzip it, pass Made#up77', 'extract the zip pw Made#up77'])(
    'are read beside an archive: "%s"',
    (message) => {
      expect(readPasswords(message).clear).toContain('Made#up77');
    },
  );

  it.each(['please pass Made#up77 to the team', 'extract it and pass the files to John'])(
    'are left alone in "%s"',
    (message) => {
      expect(readPasswords(message).hidden).toEqual([]);
    },
  );
});

describe('a very large paste', () => {
  it('is masked quickly', () => {
    const paste = Array.from(
      { length: 6000 },
      (_unused, index) => `the password is Ab#${String(index)}x9 ok.`,
    ).join('\n');
    const history = [
      user('open this', ['f1']),
      user(paste),
      user(paste),
      user('unzip with password Made#up77'),
    ];
    // The fastest of three runs: a slow pattern is slow every time, a busy machine is not.
    const runs = [1, 2, 3].map(() => {
      const startedAt = performance.now();
      const read = said(history);
      return { read, took: performance.now() - startedAt };
    });

    expect(Math.min(...runs.map((run) => run.took))).toBeLessThan(600);
    expect(runs[0]?.read.at(-1)).toBe('unzip with password [password hidden]');
  });
});

describe('what is done to a password is not the password', () => {
  it.each(['validated', 'hashed', 'encrypted', 'checked', 'generated', 'configured'])(
    'reads nothing from "where the password is %s"',
    (verb) => {
      const message = `extract the archive and find where the password is ${verb}`;

      expect(readPasswords(message).hidden).toEqual([]);
    },
  );
});

describe('long runs of punctuation in a pasted message', () => {
  it.each(['?', '"', '!'])('are read without rescanning a run of %s', (mark) => {
    const started = Date.now();

    const reading = readPasswords(`password: Zx9!${mark.repeat(100_000)}a`, true);

    expect(reading.hidden).toBeDefined();
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
