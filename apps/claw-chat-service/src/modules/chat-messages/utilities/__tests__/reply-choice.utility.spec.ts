import { describe, expect, it } from 'vitest';

import type { ChatMessage } from '../../../../generated/prisma';
import { projectReplyChoices } from '../reply-choice.utility';

function message(id: string, metadata: Record<string, unknown> | null): ChatMessage {
  return { id, role: metadata === null ? 'USER' : 'ASSISTANT', metadata } as ChatMessage;
}
function lane(id: string, extra: Record<string, unknown> = {}): ChatMessage {
  return message(id, {
    parallelExecution: true,
    parallelGroupId: 'q-1',
    status: 'completed',
    ...extra,
  });
}
const pickable = (rows: ChatMessage[]): string[] =>
  rows
    .filter(({ metadata }) => (metadata as Record<string, unknown> | null)?.['canPickReply'])
    .map(({ id }) => id);

describe('projectReplyChoices', () => {
  it('marks the finished lanes of the newest comparison', () => {
    const page = [lane('b'), lane('x', { status: 'failed' }), lane('a'), message('q-1', null)];
    expect(pickable(projectReplyChoices(page, true, true))).toEqual(['b', 'a']);
  });

  it('marks nothing once a later message exists, on an older page, or for a lane alone', () => {
    const page = [lane('b'), lane('a'), message('q-1', null)];
    expect(pickable(projectReplyChoices([message('q-2', null), ...page], true, true))).toEqual([]);
    expect(pickable(projectReplyChoices(page, true, false))).toEqual([]);
    expect(pickable(projectReplyChoices([lane('a'), message('q-1', null)], true, true))).toEqual(
      [],
    );
    expect(projectReplyChoices([], true, true)).toEqual([]);
  });

  it('keeps an unused reply in the page while on, and shows no trace of a choice while off', () => {
    const page = [lane('b', { replyChoice: 'NOT_CHOSEN' }), lane('a', { replyChoice: 'CHOSEN' })];
    expect(projectReplyChoices(page, true, true).map(({ id }) => id)).toEqual(['b', 'a']);
    expect(projectReplyChoices(page, false, true)).toEqual([lane('b'), lane('a')]);
  });
});
