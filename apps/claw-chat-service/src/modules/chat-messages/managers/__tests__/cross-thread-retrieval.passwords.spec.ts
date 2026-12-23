import type { ChatMessage } from '../../../../generated/prisma';
import { type CrossThreadRetrievalRepository } from '../../repositories/cross-thread-retrieval.repository';
import { type CrossThreadMessageRow } from '../../types/cross-thread-retrieval.types';
import { CrossThreadRetrievalManager } from '../cross-thread-retrieval.manager';

// Another chat's messages are quoted to a model as typed. A password in them must not go along with them
// (ADR-312). Every password here is made up.

const AT = (minute: number): Date => new Date(Date.UTC(2026, 7, 1, 10, minute));

function row(
  messageId: string,
  role: 'USER' | 'ASSISTANT',
  content: string,
  minute: number,
  metadata: Record<string, unknown> | null = null,
  threadId = 't-old',
): CrossThreadMessageRow {
  const createdAt = AT(minute);
  return {
    messageId,
    threadId,
    threadTitle: 'Project NILE-731 notes',
    role,
    content,
    createdAt,
    stored: {
      id: messageId,
      threadId,
      role,
      content,
      metadata,
      createdAt,
    } as unknown as ChatMessage,
  };
}

const IDENTIFIED = 'Continue the NILE-731 project. Which cities did we cover?';

async function quotedFrom(messages: CrossThreadMessageRow[], intent = IDENTIFIED): Promise<string> {
  const repo = {
    findBranchRoot: async () => Promise.resolve('t-now'),
    findBranchFamilyIds: async () => Promise.resolve(['t-now']),
    findCandidateThreads: async () =>
      Promise.resolve([
        { threadId: 't-old', title: 'Project NILE-731 notes', updatedAt: AT(30), termRarity: 3 },
      ]),
    findMessagesForThreads: async () => Promise.resolve(messages),
  } as unknown as CrossThreadRetrievalRepository;
  const result = await new CrossThreadRetrievalManager(repo).retrieve({
    userId: 'user-1',
    currentThreadId: 't-now',
    availableInputTokens: 40_000,
    enabled: true,
    intent,
  });
  return result.selections.map(({ content }) => content).join('\n');
}

describe('what another chat says about a password', () => {
  it('is not quoted when it was written next to a label, in quotes', async () => {
    const quoted = await quotedFrom([
      row('m1', 'USER', 'NILE-731: zip the notes with password "nile river 3" as 7z', 1),
    ]);

    expect(quoted).toContain('NILE-731: zip the notes');
    expect(quoted).not.toContain('nile river 3');
  });

  it('is not quoted when it was the answer to our question', async () => {
    const quoted = await quotedFrom(
      [
        row('m1', 'USER', 'open the archive with the notes', 1),
        row('m2', 'ASSISTANT', 'Send the password of the archive.', 2, {
          archiveResult: { code: 'PASSWORD_REQUIRED' },
        }),
        row('m3', 'USER', 'nile river 3', 3),
      ],
      'tell me about the nile river and its cities',
    );

    // Hidden, the reply no longer matches anything, so it is not quoted at all.
    expect(quoted).not.toContain('nile river 3');
  });

  it('is not quoted when it looks like one, wherever it stands', async () => {
    const quoted = await quotedFrom([
      row('m1', 'USER', 'NILE-731: unzip the archive, password Tiger#2024', 1),
      row('m2', 'ASSISTANT', 'NILE-731: here are the notes.', 2),
      row('m3', 'USER', 'NILE-731: and what about Tiger#2024 and the river?', 3),
    ]);

    expect(quoted).toContain('NILE-731: here are the notes.');
    expect(quoted).not.toContain('Tiger#2024');
  });

  it('leaves an ordinary chat as it was written', async () => {
    const quoted = await quotedFrom([
      row('m1', 'USER', 'NILE-731 is 6650 km long, Cairo and Luxor on it', 1),
      row('m2', 'ASSISTANT', 'NILE-731 notes: Aswan lies on it too.', 2),
    ]);

    expect(quoted).toContain('NILE-731 is 6650 km long, Cairo and Luxor on it');
    expect(quoted).toContain('NILE-731 notes: Aswan lies on it too.');
  });
});
