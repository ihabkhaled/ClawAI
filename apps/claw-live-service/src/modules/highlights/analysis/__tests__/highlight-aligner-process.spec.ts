// How the aligner process is started and spoken to. The audio of one piece is hundreds of kilobytes:
// Node's `send` then answers false although the message is on its way (found by running the real
// process on real audio, 2026-12-01).
import { EventEmitter } from 'node:events';

import { fork } from 'node:child_process';

import { HighlightAlignerProcessAdapter } from '../adapters/highlight-aligner-process.adapter';

vi.mock('node:child_process', () => ({ fork: vi.fn() }));

class FakeProcess extends EventEmitter {
  connected = true;
  readonly kill = vi.fn();
  readonly send = vi.fn((_message: unknown, done?: (error: Error | null) => void): boolean => {
    done?.(this.sendError);
    // What Node answers when its backlog is over the threshold.
    return false;
  });
  sendError: Error | null = null;
}

const request = { id: 1, samples: new Float32Array(160_000), tokens: ['hi'] };

function spawned(): {
  child: FakeProcess;
  adapter: ReturnType<HighlightAlignerProcessAdapter['spawn']>;
} {
  const child = new FakeProcess();
  vi.mocked(fork).mockReturnValue(child as never);
  return { child, adapter: new HighlightAlignerProcessAdapter().spawn() };
}

describe('HighlightAlignerProcessAdapter', () => {
  it('starts the process with an empty environment and drops its output', () => {
    spawned();

    const options = vi.mocked(fork).mock.calls.at(-1)?.[2];
    expect(options?.env).toEqual({});
    expect(options?.stdio).toEqual(['ignore', 'ignore', 'ignore', 'ipc']);
    expect(options?.serialization).toBe('advanced');
  });

  it('counts a large message as sent even when Node answers false', () => {
    const { child, adapter } = spawned();

    expect(adapter.send(request)).toBe(true);
    expect(child.kill).not.toHaveBeenCalled();
  });

  it('kills the process when the message could not be written', () => {
    const { child, adapter } = spawned();
    child.sendError = new Error('EPIPE');

    adapter.send(request);

    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('says it cannot send once the process is disconnected', () => {
    const { child, adapter } = spawned();
    child.connected = false;

    expect(adapter.send(request)).toBe(false);
    expect(child.send).not.toHaveBeenCalled();
  });

  it('reports the end of the process once, however it ends', () => {
    const { child, adapter } = spawned();
    const ended = vi.fn();
    adapter.onExit(ended);

    child.emit('error', new Error('spawn'));
    child.emit('exit', 1);

    expect(ended).toHaveBeenCalledTimes(1);
  });
});
