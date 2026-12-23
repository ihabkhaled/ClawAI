import { JobGate } from '../jobs/job-gate';

const limits = { concurrency: 1, queueMaxDepth: 1, queueWaitMs: 2000 };
const signal = new AbortController().signal;

describe('JobGate', () => {
  it('runs one, queues one and refuses the third, then hands the slot on', async () => {
    const gate = new JobGate();
    const first = await gate.enter(limits, signal);
    const second = gate.enter(limits, signal);
    expect(await gate.enter(limits, signal)).toBeNull();
    expect(gate.queued).toBe(1);
    first?.();
    first?.();
    const release = await second;
    expect(release).not.toBeNull();
    expect(gate.active).toBe(1);
    release?.();
    expect(gate.active).toBe(0);
  });

  it('gives up after the wait and on a cancelled caller', async () => {
    const gate = new JobGate();
    await gate.enter(limits, signal);
    expect(await gate.enter({ ...limits, queueWaitMs: 20 }, signal)).toBeNull();
    const controller = new AbortController();
    const waiting = gate.enter(limits, controller.signal);
    controller.abort();
    expect(await waiting).toBeNull();
    expect(gate.queued).toBe(0);
  });
});
