import type {
  HeadlessBrowserServerHandle,
  HeadlessRecycleResult,
} from '../types/headless-browser.types';

/**
 * Owns the one Chromium of the `research-browser` container (leak fix, 2026-12-18). Chromium never gives its
 * memory back while it runs, so it is restarted on request (research-service asks after a page count or a size)
 * and restarted at once when it dies. Launches are serialised: two requests never start two browsers on one port.
 */
export class HeadlessBrowserSupervisor {
  private server: HeadlessBrowserServerHandle | null = null;
  private closing = false;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly launch: () => Promise<HeadlessBrowserServerHandle>,
    private readonly readRssMb: (pid: number) => Promise<number>,
    private readonly log: (message: string) => void,
    /** Called when Chromium cannot be started again; the container's restart policy takes over. */
    private readonly fatal: (error: unknown) => void,
  ) {}

  async start(): Promise<void> {
    await this.serialise(async () => this.startLocked());
  }

  async rssMb(): Promise<number> {
    const pid = this.server?.process().pid;
    return pid === undefined ? 0 : this.readRssMb(pid);
  }

  /** Restarts the browser; with `maxRssMb` only when its memory is at or over that size. */
  async recycle(maxRssMb?: number): Promise<HeadlessRecycleResult> {
    return this.serialise(async () => {
      const rssMb = await this.rssMb();
      if (maxRssMb !== undefined && rssMb < maxRssMb) {
        return { recycled: false, rssMb };
      }
      await this.stopLocked();
      try {
        await this.startLocked();
      } catch (error: unknown) {
        this.fatal(error);
        throw error;
      }
      this.log(`research-browser: Chromium restarted (was ${String(rssMb)} MB)`);
      return { recycled: true, rssMb };
    });
  }

  async close(): Promise<void> {
    this.closing = true;
    await this.serialise(async () => this.stopLocked());
  }

  private async startLocked(): Promise<void> {
    const server = await this.launch();
    this.server = server;
    // A crash (out of memory, a kill) relaunches at once; a stop we asked for clears `this.server` first.
    server.process().once('exit', () => {
      if (this.closing || this.server !== server) {
        return;
      }
      this.server = null;
      this.log('research-browser: Chromium exited on its own, starting it again');
      void this.serialise(async () =>
        this.server === null ? this.startLocked() : undefined,
      ).catch((error: unknown) => {
        this.log(`research-browser: relaunch failed: ${String(error)}`);
        this.fatal(error);
      });
    });
  }

  private async stopLocked(): Promise<void> {
    const server = this.server;
    this.server = null;
    await server?.close();
  }

  private async serialise<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => null);
    return run;
  }
}
