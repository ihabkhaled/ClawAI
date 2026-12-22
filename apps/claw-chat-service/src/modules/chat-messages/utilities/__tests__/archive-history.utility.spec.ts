// What a model may read of a thread with an archive (ADR-312). Every password here is made up.

import { ArchiveResultCode } from '@claw/shared-types';
import { type ChatMessage, MessageRole } from '../../../../generated/prisma';
import { withoutArchivePasswords } from '../archive-history.utility';

const user = (content: string, metadata: unknown = null): ChatMessage =>
  ({ role: MessageRole.USER, content, metadata }) as unknown as ChatMessage;
const asked = (code: ArchiveResultCode): ChatMessage =>
  ({
    role: MessageRole.ASSISTANT,
    content: 'Send me the password.',
    metadata: { archiveResult: { code } },
  }) as unknown as ChatMessage;
const filed = user('open this', { fileIds: ['f1'] });
const said = (messages: ChatMessage[]): string =>
  withoutArchivePasswords(messages)
    .map((message) => message.content)
    .join(' | ');

describe('withoutArchivePasswords', () => {
  it.each(['sunshine', 'Summer 2024!', 'MyS3cret!'])(
    'hides the reply %s to the password question, on every later turn',
    (password) => {
      const history = [
        filed,
        asked(ArchiveResultCode.PASSWORD_REQUIRED),
        user(password),
        user('and now tell me a joke'),
      ];

      expect(said(history)).not.toContain(password);
    },
  );

  it('hides a password written long before the last few messages', () => {
    const history = [
      user('unzip with password Made#up77', { fileIds: ['f1'] }),
      ...Array.from({ length: 30 }, (_u, index) => user(`note ${String(index)}`)),
    ];

    expect(said(history)).not.toContain('Made#up77');
  });

  it('changes no ordinary word in a thread with a file', () => {
    const history = [
      filed,
      user('fix utf8mb4 in user_id2, run python3 on Windows11'),
      user('the password validation is broken. Fix the validation'),
      user('Why does my reset password email never arrive?'),
    ];

    expect(withoutArchivePasswords(history)).toEqual(history);
  });

  it('leaves a chat about passwords with no file or archive alone', () => {
    const history = [user('is the password Abc#12345 strong?')];

    expect(withoutArchivePasswords(history)).toEqual(history);
  });
});
