import { describe, expect, it } from 'vitest';

import { ComposeStopsManager } from '../compose-stops.manager';

describe('ComposeStopsManager', () => {
  it('refuses a second start of the same request', () => {
    const stops = new ComposeStopsManager();
    const caller = new AbortController().signal;
    expect(stops.begin('u1', 'r1', caller)).not.toBeNull();
    expect(stops.begin('u1', 'r1', caller)).toBeNull();
  });

  it('keeps requests of different users apart', () => {
    const stops = new ComposeStopsManager();
    const caller = new AbortController().signal;
    stops.begin('u1', 'r1', caller);
    expect(stops.begin('u2', 'r1', caller)).not.toBeNull();
    expect(stops.stop('u3', 'r1')).toBe(false);
  });

  it('aborts the run on Stop and frees the request when it ends', () => {
    const stops = new ComposeStopsManager();
    const run = stops.begin('u1', 'r1', new AbortController().signal);
    expect(stops.stop('u1', 'r1')).toBe(true);
    expect(run?.signal.aborted).toBe(true);
    run?.end();
    expect(stops.stop('u1', 'r1')).toBe(false);
    expect(stops.begin('u1', 'r1', new AbortController().signal)).not.toBeNull();
  });

  it('aborts the run when the caller hangs up', () => {
    const stops = new ComposeStopsManager();
    const caller = new AbortController();
    const run = stops.begin('u1', 'r1', caller.signal);
    caller.abort();
    expect(run?.signal.aborted).toBe(true);
  });
});
