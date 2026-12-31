import { describe, expect, it } from 'vitest';

import { createThreadSchema } from '../create-thread.dto';
import { updateThreadSchema } from '../update-thread.dto';

describe('thread titles', () => {
  it.each(['', '    ', '\n\t'])('refuses to rename a thread to the blank %j', (title) => {
    expect(updateThreadSchema.safeParse({ title }).success).toBe(false);
  });

  it('trims a new name and still allows an update without one', () => {
    expect(updateThreadSchema.parse({ title: '  خطة السفر ' }).title).toBe('خطة السفر');
    expect(updateThreadSchema.parse({ isPinned: true }).title).toBeUndefined();
  });

  it('reads a blank title on a new thread as none, so the thread names itself later', () => {
    expect(createThreadSchema.parse({ title: '   ' }).title).toBeUndefined();
    expect(createThreadSchema.parse({ title: ' Plan ' }).title).toBe('Plan');
  });
});
