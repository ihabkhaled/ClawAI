import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { TransformSlotsManager } from '../transform-slots.manager';

const LIMITS = {
  'file.transform.maxConcurrent': '2',
  'file.transform.maxConcurrentPerUser': '1',
  'file.transform.maxWaiting': '4',
  'file.transform.maxWaitingPerUser': '2',
  'file.transform.maxWaitMs': '60000',
};

type Asked = {
  name: string;
  /** Not there while the request waits. */
  answer?: (() => void) | string;
  hangUp: () => void;
};

let slots: TransformSlotsManager;
let started: string[];

async function open(limits: Record<string, string> = {}): Promise<void> {
  const rows = Object.entries({ ...LIMITS, ...limits });
  slots = new TransformSlotsManager(
    await createLoadedSettingsReader(async () => rows.map(([key, value]) => storedRow(key, value))),
  );
}

async function ask(userId: string, name = userId): Promise<Asked> {
  const controller = new AbortController();
  const asked: Asked = { name, hangUp: () => controller.abort() };
  void slots.enter(userId, controller.signal).then((answer) => {
    asked.answer = answer;
    if (typeof answer === 'function') {
      started.push(name);
    }
  });
  await settled();
  return asked;
}

async function settled(): Promise<void> {
  await vi.advanceTimersByTimeAsync(0);
}

async function leave({ answer, name }: Asked): Promise<void> {
  if (typeof answer !== 'function') {
    throw new TypeError(`${name} never started`);
  }
  answer();
  await settled();
}

beforeEach(async () => {
  vi.useFakeTimers();
  started = [];
  await open();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a place among the running conversions', () => {
  it('a request over the limit waits, and starts when a place comes free', async () => {
    const [a, , c] = [await ask('a'), await ask('b'), await ask('c')];
    expect(started).toEqual(['a', 'b']);
    expect(c.answer).toBeUndefined();

    await leave(a);

    expect(started).toEqual(['a', 'b', 'c']);
  });

  it('first come, first served', async () => {
    const [a, b] = [await ask('a'), await ask('b')];
    const c = await ask('c');
    await ask('d');
    await ask('e');

    await leave(a);
    await leave(b);
    await leave(c);

    expect(started).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('a user at their own limit does not hold up the people behind them', async () => {
    const mine = await ask('a', 'a1');
    await ask('a', 'a2');

    await ask('b');
    expect(started).toEqual(['a1', 'b']);

    await ask('c');
    await leave(mine);
    // a2 came before c, and has its turn now that a1 is done.
    expect(started).toEqual(['a1', 'b', 'a2']);
  });

  it('one user cannot fill the line', async () => {
    await ask('a', 'a1');
    await ask('a', 'a2');
    await ask('a', 'a3');

    expect((await ask('a', 'a4')).answer).toBe('user_full');
    await ask('b');
    const late = await ask('c');
    expect(started).toEqual(['a1', 'b']);
    expect(late.answer).toBeUndefined();
  });

  it('a full line refuses the next at once', async () => {
    for (const user of ['a', 'b', 'c', 'd', 'e', 'f']) {
      await ask(user);
    }

    expect((await ask('g')).answer).toBe('service_full');
  });

  it('a place is given back once, however often it is returned', async () => {
    const a = await ask('a');
    await ask('b');
    await ask('c');
    await ask('d');

    await leave(a);
    await leave(a);

    expect(started).toEqual(['a', 'b', 'c']);
  });
});

describe('the end of a wait', () => {
  it('is busy after the longest wait, says whose limit it was, and frees the place in the line', async () => {
    const a = await ask('a', 'a1');
    const mine = await ask('a', 'a2');
    const b = await ask('b');
    const other = await ask('c');

    await vi.advanceTimersByTimeAsync(59_999);
    expect([mine.answer, other.answer]).toEqual([undefined, undefined]);
    await vi.advanceTimersByTimeAsync(1);

    expect([mine.answer, other.answer]).toEqual(['user_full', 'service_full']);
    await leave(a);
    await leave(b);
    expect(started).toEqual(['a1', 'b']);
  });

  it('with no waiting time the answer is busy at once, as before', async () => {
    await open({ 'file.transform.maxWaitMs': '0' });
    await ask('a', 'a1');
    await ask('b');

    expect((await ask('a', 'a2')).answer).toBe('user_full');
    expect((await ask('c')).answer).toBe('service_full');
  });

  it('a caller that hangs up leaves the line, and the next one moves up', async () => {
    const a = await ask('a');
    await ask('b');
    const gone = await ask('c');
    await ask('d');

    gone.hangUp();
    await settled();
    await leave(a);

    expect(gone.answer).toBe('service_full');
    expect(started).toEqual(['a', 'b', 'd']);
  });

  it('a caller that is already gone takes no place', async () => {
    const answer = await slots.enter('a', AbortSignal.abort());

    expect(answer).toBe('service_full');
    await ask('b');
    await ask('c');
    expect(started).toEqual(['b', 'c']);
  });

  it('a hang-up after the start gives nothing back twice', async () => {
    const a = await ask('a');
    await ask('b');
    await ask('c');

    a.hangUp();
    await settled();

    expect(started).toEqual(['a', 'b']);
  });

  it('a shutdown answers everyone who waits and starts nobody after it', async () => {
    const a = await ask('a');
    await ask('b');
    const waiting = [await ask('c'), await ask('d')];

    slots.onModuleDestroy();
    await settled();
    await leave(a);

    expect(waiting.map(({ answer }) => answer)).toEqual(['service_full', 'service_full']);
    expect((await ask('e')).answer).toBe('service_full');
    expect(started).toEqual(['a', 'b']);
    expect(vi.getTimerCount()).toBe(0);
  });
});
