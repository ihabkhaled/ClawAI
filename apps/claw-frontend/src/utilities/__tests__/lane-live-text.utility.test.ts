import { describe, expect, it } from 'vitest';

import type { ChatMessage, LaneLiveText } from '@/types';
import { appendLaneDelta, displayModelName } from '@/utilities/lane-live-text.utility';
import { groupParallelMessages } from '@/utilities/parallel.utility';

const event = (model: string): { laneId: string; provider: string; model: string } => ({
  laneId: `g:P:${model}`,
  provider: 'P',
  model,
});

describe('live text of a multi-model run', () => {
  it('keeps interleaved lanes apart, each under its own name, in the order they started', () => {
    const lanes = new Map<string, LaneLiveText>();

    appendLaneDelta(lanes, event('one'), 'content', 'Hello ');
    appendLaneDelta(lanes, event('models/two'), 'content', 'Bonjour ');
    appendLaneDelta(lanes, event('one'), 'content', 'there');
    const text = appendLaneDelta(lanes, event('models/two'), 'content', 'toi');

    expect(text).toBe('**P / one**\n\nHello there\n\n---\n\n**P / two**\n\nBonjour toi');
  });

  it('leaves a lane with no words yet out of that text', () => {
    const lanes = new Map<string, LaneLiveText>();

    appendLaneDelta(lanes, event('thinker'), 'reasoning', 'hmm');

    expect(appendLaneDelta(lanes, event('talker'), 'content', 'hi')).toBe('**P / talker**\n\nhi');
  });

  it('closes an open code block so the next model is not drawn inside it', () => {
    const lanes = new Map<string, LaneLiveText>();

    appendLaneDelta(lanes, event('one'), 'content', '```js\nconst a = 1;');
    const text = appendLaneDelta(lanes, event('two'), 'content', 'hi');

    expect(text).toBe('**P / one**\n\n```js\nconst a = 1;\n```\n\n---\n\n**P / two**\n\nhi');
  });

  it('leaves a closed code block, and a shorter fence inside a longer one, alone', () => {
    const lanes = new Map<string, LaneLiveText>();
    const closed = '````md\n```\n````';

    expect(appendLaneDelta(lanes, event('one'), 'content', closed)).toBe(
      `**P / one**\n\n${closed}`,
    );
  });

  it('shows a provider model path by its id', () => {
    expect(displayModelName('models/gemini-3.5-flash')).toBe('gemini-3.5-flash');
    expect(displayModelName('deepseek-v4.1-flash')).toBe('deepseek-v4.1-flash');
  });
});

describe('compare card order', () => {
  const row = (id: string, parallelLaneIndex?: number): ChatMessage =>
    ({
      id,
      metadata: {
        parallelExecution: true,
        parallelGroupId: 'g',
        ...(parallelLaneIndex === undefined ? {} : { parallelLaneIndex }),
      },
    }) as unknown as ChatMessage;

  const orderOf = (rows: ChatMessage[]): string[] =>
    groupParallelMessages(rows).flatMap((item) =>
      item.kind === 'parallel' ? item.messages.map((message) => message.id) : [],
    );

  it('follows the order the models were picked, not the order the rows arrived', () => {
    expect(orderOf([row('c', 2), row('a', 0), row('b', 1)])).toEqual(['a', 'b', 'c']);
  });

  it('leaves rows written before the lane index as they are', () => {
    expect(orderOf([row('z'), row('y')])).toEqual(['z', 'y']);
  });
});
