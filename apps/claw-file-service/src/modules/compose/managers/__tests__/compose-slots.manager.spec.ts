import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TransformReason } from '../../../file-transform/enums/transform-reason.enum';
import {
  createLoadedSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';
import { ComposeSlotsManager } from '../compose-slots.manager';

const LIMITS = {
  'file.compose.maxConcurrent': '1',
  'file.compose.maxConcurrentPerUser': '1',
  'file.compose.maxWaiting': '2',
  'file.compose.maxWaitMs': '60000',
};

let slots: ComposeSlotsManager;

async function open(limits: Record<string, string> = {}): Promise<void> {
  const rows = Object.entries({ ...LIMITS, ...limits });
  slots = new ComposeSlotsManager(
    await createLoadedSettingsReader(async () => rows.map(([key, value]) => storedRow(key, value))),
  );
}

describe('ComposeSlotsManager', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('gives the one place to the first render and the next one waits for it', async () => {
    await open();
    const first = await slots.enter('u1', new AbortController().signal);
    expect(typeof first).toBe('function');
    let second: unknown = null;
    void slots.enter('u2', new AbortController().signal).then((answer) => {
      second = answer;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(second).toBeNull();
    (first as () => void)();
    await vi.advanceTimersByTimeAsync(0);
    expect(typeof second).toBe('function');
  });

  it('answers busy at once when waiting is off', async () => {
    await open({ 'file.compose.maxWaitMs': '0' });
    await slots.enter('u1', new AbortController().signal);
    await expect(slots.enter('u2', new AbortController().signal)).resolves.toBe(
      TransformReason.SERVICE_FULL,
    );
  });

  it('names the user limit when that user holds the place', async () => {
    await open({ 'file.compose.maxWaitMs': '0' });
    await slots.enter('u1', new AbortController().signal);
    await expect(slots.enter('u1', new AbortController().signal)).resolves.toBe(
      TransformReason.USER_FULL,
    );
  });

  it('answers busy after the wait limit', async () => {
    await open({ 'file.compose.maxWaitMs': '1000' });
    await slots.enter('u1', new AbortController().signal);
    const waiting = slots.enter('u2', new AbortController().signal);
    await vi.advanceTimersByTimeAsync(1001);
    await expect(waiting).resolves.toBe(TransformReason.SERVICE_FULL);
  });

  it('leaves the line when the caller hangs up', async () => {
    await open();
    await slots.enter('u1', new AbortController().signal);
    const controller = new AbortController();
    const waiting = slots.enter('u2', controller.signal);
    controller.abort();
    await expect(waiting).resolves.toBe(TransformReason.SERVICE_FULL);
  });

  it('gives a place back only once', async () => {
    await open({ 'file.compose.maxConcurrent': '2', 'file.compose.maxWaitMs': '0' });
    const leave = await slots.enter('u1', new AbortController().signal);
    (leave as () => void)();
    (leave as () => void)();
    const a = await slots.enter('u2', new AbortController().signal);
    const b = await slots.enter('u3', new AbortController().signal);
    expect(typeof a).toBe('function');
    expect(typeof b).toBe('function');
    await expect(slots.enter('u4', new AbortController().signal)).resolves.toBe(
      TransformReason.SERVICE_FULL,
    );
  });
});
