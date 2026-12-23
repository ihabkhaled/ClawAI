import { describe, expect, it } from 'vitest';

import type { MessageRoutedData } from '../../types/execution.types';
import { routedRunIdOf } from '../plugin-refs.utility';

// F3: the run id of a chat turn comes from the request, not from the moment routing answered it. A redelivered
// message.created is routed again with a NEW `timestamp`; the run (and so the ledger and the consent) must not restart.

const routed = (extra: Partial<MessageRoutedData>): MessageRoutedData =>
  ({
    messageId: 'msg-1',
    threadId: 'thread-1',
    timestamp: '2026-12-23T10:00:00.000Z',
    ...extra,
  }) as MessageRoutedData;

describe('routedRunIdOf', () => {
  it('a redelivery of one request keeps one run id, though routing stamped it again', () => {
    const first = routed({
      requestedAt: '2026-12-23T09:59:58.000Z',
      timestamp: '2026-12-23T10:00:00.000Z',
    });
    const again = routed({
      requestedAt: '2026-12-23T09:59:58.000Z',
      timestamp: '2026-12-23T10:04:00.000Z',
    });
    expect(routedRunIdOf(again)).toBe(routedRunIdOf(first));
  });

  it('Regenerate and edit publish a new request, so they are a new run', () => {
    const sent = routed({ requestedAt: '2026-12-23T09:59:58.000Z' });
    const regenerated = routed({ requestedAt: '2026-12-23T10:10:00.000Z' });
    expect(routedRunIdOf(regenerated)).not.toBe(routedRunIdOf(sent));
  });

  it('an older routing-service (no request stamp) falls back to the routing time, as before', () => {
    const run = routedRunIdOf(routed({}));
    expect(run).toBe('msg-1@2026-12-23T10:00:00.000Z');
  });
});
