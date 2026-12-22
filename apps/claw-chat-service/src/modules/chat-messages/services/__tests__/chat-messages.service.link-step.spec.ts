import { describe, expect, it, vi } from 'vitest';

import { ChatMessagesService } from '../chat-messages.service';

// A chat that holds an archive still takes a file the message itself asks for (ADR-315).

const reply = { response: { content: 'here' }, metadata: {} };

function setup(archiveFileIds: string[] | null) {
  const handle = vi.fn(async () => reply);
  const completeFixedReply = vi.fn();
  const service = Object.assign(Object.create(ChatMessagesService.prototype), {
    archiveTurn: {
      handle: vi.fn(async () =>
        archiveFileIds === null ? null : { reply: null, fileIds: archiveFileIds },
      ),
    },
    linkFileTurn: { handle },
    completeFixedReply,
  }) as { stepBeforeTheModel: (...args: unknown[]) => Promise<{ answered: boolean }> };
  const run = (content: string, metadata: Record<string, unknown> | null = null) =>
    service.stepBeforeTheModel(
      { threadId: 't1', selectedProvider: 'OLLAMA' },
      Date.now(),
      { userId: 'u1' },
      [{ role: 'USER', content, metadata }],
    );
  return { run, handle, completeFixedReply };
}

describe('the link step in a chat that already holds an archive', () => {
  it('runs for a link in the current message', async () => {
    const { run, handle } = setup(['inside-1']);

    await expect(run('https://example.com/a.png as jpg')).resolves.toEqual({ answered: true });
    expect(handle).toHaveBeenCalledOnce();
  });

  it('runs for a file attached to the current message', async () => {
    const { run, handle } = setup(['inside-1']);

    await run('as jpg', { fileIds: ['f9'] });
    expect(handle).toHaveBeenCalledOnce();
  });

  it('runs when the archive step reads nothing this turn', async () => {
    const { run, handle } = setup([]);

    await run('png please');
    expect(handle).toHaveBeenCalledOnce();
  });

  it('leaves a question about the archive to the archive step', async () => {
    const { run, handle } = setup(['inside-1']);

    await expect(run('what is in the report?')).resolves.toMatchObject({ answered: false });
    expect(handle).not.toHaveBeenCalled();
  });

  it('runs in a chat with no archive', async () => {
    const { run, handle } = setup(null);

    await run('png please');
    expect(handle).toHaveBeenCalledOnce();
  });
});
