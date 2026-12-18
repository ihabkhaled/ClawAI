import { type Mock, vi } from 'vitest';

import type { HeadlessBrowserServerHandle } from '../../types/headless-browser.types';
import { HeadlessBrowserSupervisor } from '../headless-browser-supervisor.utility';

type FakeServer = HeadlessBrowserServerHandle & { crash: () => void; close: Mock };

function fakeServer(pid: number): FakeServer {
  let onExit: () => void = vi.fn();
  return {
    process: () => ({
      pid,
      once: (_event: 'exit', listener: () => void) => {
        onExit = listener;
      },
    }),
    close: vi.fn().mockResolvedValue(undefined),
    crash: () => {
      onExit();
    },
  };
}

describe('HeadlessBrowserSupervisor', () => {
  let servers: FakeServer[];
  let launch: Mock;
  let rss: Mock;
  let fatal: Mock;
  let supervisor: HeadlessBrowserSupervisor;

  beforeEach(() => {
    servers = [];
    launch = vi.fn().mockImplementation(() => {
      const server = fakeServer(100 + servers.length);
      servers.push(server);
      return Promise.resolve(server);
    });
    rss = vi.fn().mockResolvedValue(900);
    fatal = vi.fn();
    supervisor = new HeadlessBrowserSupervisor(launch, rss, vi.fn(), fatal);
  });

  it('restarts the browser on request: closes the old one, then starts a new one', async () => {
    await supervisor.start();
    const result = await supervisor.recycle();
    expect(result).toEqual({ recycled: true, rssMb: 900 });
    expect(servers[0]?.close).toHaveBeenCalledTimes(1);
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('restarts only when the memory is at or over the size asked for', async () => {
    await supervisor.start();
    expect(await supervisor.recycle(1000)).toEqual({ recycled: false, rssMb: 900 });
    expect(launch).toHaveBeenCalledTimes(1);
    expect((await supervisor.recycle(900)).recycled).toBe(true);
  });

  it('starts the browser again when it dies on its own', async () => {
    await supervisor.start();
    servers[0]?.crash();
    await vi.waitFor(() => {
      expect(launch).toHaveBeenCalledTimes(2);
    });
  });

  it('does not treat a restart it asked for as a crash', async () => {
    await supervisor.start();
    await supervisor.recycle();
    servers[0]?.crash();
    await supervisor.rssMb();
    expect(launch).toHaveBeenCalledTimes(2);
  });

  it('stays down after close()', async () => {
    await supervisor.start();
    await supervisor.close();
    servers[0]?.crash();
    expect(launch).toHaveBeenCalledTimes(1);
  });

  it('reports fatal when Chromium cannot be started again', async () => {
    await supervisor.start();
    launch.mockRejectedValueOnce(new Error('no chromium'));
    await expect(supervisor.recycle()).rejects.toThrow('no chromium');
    expect(fatal).toHaveBeenCalledTimes(1);
  });

  it('never runs two launches at once', async () => {
    await supervisor.start();
    await Promise.all([supervisor.recycle(), supervisor.recycle()]);
    expect(launch).toHaveBeenCalledTimes(3);
    expect(servers[1]?.close).toHaveBeenCalledTimes(1);
  });
});
