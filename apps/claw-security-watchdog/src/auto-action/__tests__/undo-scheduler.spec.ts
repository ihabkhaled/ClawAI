import { describe, expect, it, vi } from 'vitest';
import { TimeoutScheduler } from '../undo-scheduler';

describe('TimeoutScheduler', () => {
  it('invokes the callback after the given delay', () => {
    vi.useFakeTimers();
    try {
      const scheduler = new TimeoutScheduler();
      const callback = vi.fn();
      scheduler.schedule(callback, 1000);

      expect(callback).not.toHaveBeenCalled();
      vi.advanceTimersByTime(999);
      expect(callback).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(callback).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancel() prevents the callback from firing', () => {
    vi.useFakeTimers();
    try {
      const scheduler = new TimeoutScheduler();
      const callback = vi.fn();
      const handle = scheduler.schedule(callback, 1000);
      handle.cancel();
      vi.advanceTimersByTime(5000);
      expect(callback).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
