import { ByteBudget } from '../byte-budget.utility';

const MIB = 1024 * 1024;
const MAX_WAIT_MS = 90_000;

/** A task that holds its place until `finish` is called, and records when it started. */
function heldTask(
  started: string[],
  name: string,
): { task: () => Promise<string>; finish: () => void } {
  let finish: () => void = vi.fn();
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return {
    task: async () => {
      started.push(name);
      await gate;
      return name;
    },
    finish,
  };
}

/** Lets every promise callback that is already queued run. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await Promise.resolve();
  }
}

describe('ByteBudget', () => {
  it('runs files that fit together at the same time and holds the rest', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const started: string[] = [];
    const first = heldTask(started, 'first');
    const second = heldTask(started, 'second');
    const third = heldTask(started, 'third');
    const results = [
      budget.run(45 * MIB, first.task),
      budget.run(45 * MIB, second.task),
      budget.run(45 * MIB, third.task),
    ];
    await settle();
    expect(started).toEqual(['first', 'second']);
    expect(budget.queued).toBe(1);

    first.finish();
    await settle();
    expect(started).toEqual(['first', 'second', 'third']);
    expect(budget.queued).toBe(0);

    second.finish();
    third.finish();
    expect(await Promise.all(results)).toEqual(['first', 'second', 'third']);
  });

  it('never holds more than its capacity: six 45 MiB tasks run two at a time', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    let running = 0;
    let peak = 0;
    const tasks = Array.from({ length: 6 }, () =>
      budget.run(45 * MIB, async () => {
        running += 1;
        peak = Math.max(peak, running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running -= 1;
      }),
    );
    await Promise.all(tasks);
    expect(peak).toBe(2);
    expect(running).toBe(0);
  });

  it('starts waiting tasks in arrival order, so a large one is not starved', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const started: string[] = [];
    const holder = heldTask(started, 'holder');
    const large = heldTask(started, 'large');
    const small = heldTask(started, 'small');
    const results = [
      budget.run(60 * MIB, holder.task),
      budget.run(60 * MIB, large.task),
      // Fits in what is free (40 MiB) but arrived after `large`, so it waits behind it.
      budget.run(30 * MIB, small.task),
    ];
    await settle();
    expect(started).toEqual(['holder']);

    holder.finish();
    await settle();
    expect(started).toEqual(['holder', 'large', 'small']);

    large.finish();
    small.finish();
    await Promise.all(results);
  });

  it('runs a file bigger than the whole budget alone instead of waiting forever', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const started: string[] = [];
    const huge = heldTask(started, 'huge');
    const other = heldTask(started, 'other');
    const results = [budget.run(500 * MIB, huge.task), budget.run(10 * MIB, other.task)];
    await settle();
    expect(started).toEqual(['huge']);

    huge.finish();
    await settle();
    expect(started).toEqual(['huge', 'other']);
    other.finish();
    await Promise.all(results);
  });

  it('weighs a size that is not a number as the heaviest file instead of waiting forever', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    await expect(budget.run(Number.NaN, async () => 'weighed')).resolves.toBe('weighed');
    await expect(budget.run(undefined as unknown as number, async () => 'unknown')).resolves.toBe(
      'unknown',
    );
    expect(budget.queued).toBe(0);
  });

  it('says whether a file would have to wait, without taking a place', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const started: string[] = [];
    const held = heldTask(started, 'held');
    expect(budget.wouldWait(60 * MIB)).toBe(false);

    const result = budget.run(60 * MIB, held.task);
    await settle();
    expect(budget.wouldWait(30 * MIB)).toBe(false);
    expect(budget.wouldWait(60 * MIB)).toBe(true);
    // A small file never waits, and asking changed nothing: the same answers again.
    expect(budget.wouldWait(1024)).toBe(false);
    expect(budget.wouldWait(60 * MIB)).toBe(true);
    expect(budget.queued).toBe(0);

    held.finish();
    await result;
    expect(budget.wouldWait(60 * MIB)).toBe(false);
  });

  it('lets a small file straight through, even while the budget is full', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const started: string[] = [];
    const big = heldTask(started, 'big');
    const waiting = heldTask(started, 'waiting');
    const results = [budget.run(100 * MIB, big.task), budget.run(50 * MIB, waiting.task)];
    await settle();
    expect(await budget.run(2048, async () => 'small')).toBe('small');
    expect(started).toEqual(['big']);

    big.finish();
    await settle();
    waiting.finish();
    await Promise.all(results);
  });

  it('gives its place back when a task throws, and passes the error on', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const failing = budget.run(100 * MIB, () => Promise.reject(new Error('disk full')));
    const next = budget.run(100 * MIB, async () => 'next');
    await expect(failing).rejects.toThrow('disk full');
    await expect(next).resolves.toBe('next');
    expect(budget.queued).toBe(0);
  });

  it('a caller that leaves gives up its place in the line, and the next one moves up', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const started: string[] = [];
    const holder = heldTask(started, 'holder');
    const large = heldTask(started, 'large');
    const small = heldTask(started, 'small');
    const caller = new AbortController();
    const held = budget.run(60 * MIB, holder.task);
    const gone = budget.run(60 * MIB, large.task, caller.signal);
    const next = budget.run(30 * MIB, small.task);

    caller.abort();

    await expect(gone).rejects.toMatchObject({ name: 'AbortError' });
    await settle();
    expect(started).toEqual(['holder', 'small']);
    expect(budget.queued).toBe(0);
    holder.finish();
    small.finish();
    await Promise.all([held, next]);
    await expect(budget.run(100 * MIB, async () => 'whole')).resolves.toBe('whole');
  });

  it('a caller that left before it asked starts nothing, and one that leaves later changes nothing', async () => {
    const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
    const started: string[] = [];
    const task = heldTask(started, 'running');
    const caller = new AbortController();
    const running = budget.run(60 * MIB, task.task, caller.signal);
    caller.abort();

    await expect(budget.run(1, async () => 'ran', caller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(budget.wouldWait(60 * MIB)).toBe(true);
    task.finish();
    await expect(running).resolves.toBe('running');
    expect(budget.wouldWait(100 * MIB)).toBe(false);
  });

  describe('a wait that never ends', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('starts a waiting file after the longest wait, even though the place is still held', async () => {
      const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
      const started: string[] = [];
      const stuck = heldTask(started, 'stuck');
      const waiting = heldTask(started, 'waiting');
      const results = [budget.run(100 * MIB, stuck.task), budget.run(60 * MIB, waiting.task)];
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS - 1);
      expect(started).toEqual(['stuck']);
      expect(budget.queued).toBe(1);

      await vi.advanceTimersByTimeAsync(2);
      expect(started).toEqual(['stuck', 'waiting']);
      expect(budget.queued).toBe(0);

      stuck.finish();
      waiting.finish();
      await Promise.all(results);
    });

    it('keeps the accounting right afterwards: a later file waits for both to finish', async () => {
      const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
      const started: string[] = [];
      const stuck = heldTask(started, 'stuck');
      const forced = heldTask(started, 'forced');
      const later = heldTask(started, 'later');
      const results = [
        budget.run(100 * MIB, stuck.task),
        budget.run(60 * MIB, forced.task),
        budget.run(60 * MIB, later.task),
      ];
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS + 1);
      expect(started).toEqual(['stuck', 'forced', 'later']);
      stuck.finish();
      forced.finish();
      later.finish();
      await Promise.all(results);

      // Every place came back: the whole budget is free again.
      await expect(budget.run(100 * MIB, async () => 'free')).resolves.toBe('free');
      expect(budget.queued).toBe(0);
    });

    it('does not start a file twice when its place frees up before the limit', async () => {
      const budget = new ByteBudget(100 * MIB, MIB, MAX_WAIT_MS);
      const started: string[] = [];
      const first = heldTask(started, 'first');
      const second = heldTask(started, 'second');
      const results = [budget.run(100 * MIB, first.task), budget.run(100 * MIB, second.task)];
      first.finish();
      await vi.advanceTimersByTimeAsync(10);
      expect(started).toEqual(['first', 'second']);
      // The timer of `second` was cleared: running past the limit starts nothing more.
      await vi.advanceTimersByTimeAsync(MAX_WAIT_MS * 2);
      expect(started).toEqual(['first', 'second']);
      second.finish();
      await Promise.all(results);
      expect(budget.queued).toBe(0);
    });
  });
});
