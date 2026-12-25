import { describe, expect, it, vi } from 'vitest';

import { ContextSaveClient } from '../context-save.client';

const args = {
  userId: 'u1',
  threadId: 't1',
  sourceMessageId: 'm1',
  type: 'FACT',
  content: 'x',
};

async function sent(extra: { outsideText?: boolean | undefined }): Promise<object> {
  const client = new ContextSaveClient();
  const post = vi
    .spyOn(client as unknown as { post: (...a: unknown[]) => Promise<object> }, 'post')
    .mockResolvedValue({ ok: false, data: {} });
  await client.saveMemory({ ...args, ...extra });
  return post.mock.calls[0]?.[1] as object;
}

describe('the origin sent with a memory saved from a chat', () => {
  it.each([true, false])('says %s', async (outsideText) => {
    await expect(sent({ outsideText })).resolves.toMatchObject({ outsideText });
  });

  it('says nothing when it cannot be told', async () => {
    await expect(sent({ outsideText: undefined })).resolves.not.toHaveProperty('outsideText');
  });
});
