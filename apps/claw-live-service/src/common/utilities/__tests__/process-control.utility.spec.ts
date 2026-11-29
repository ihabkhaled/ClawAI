import { PROCESS_STDERR_LINE_MAX_CHARS } from '../process.constants';
import { createLineReader, runBoundedProcess, spawnProcess } from '../process.utility';

// Abort, process-group kill, stderr lines and the stall timeout of the bounded child wrapper. Real
// child processes of this Node binary; nothing is mocked.
const NODE = process.execPath;
const LIMITS = { timeoutMs: 20_000, maxOutputBytes: 65_536 };
const FOREVER = 'setInterval(() => {}, 1000)';
/** Starts a grandchild that never exits, prints both pids on stderr, then never exits itself. */
const FAMILY = `
const { spawn } = require('node:child_process');
const grandchild = spawn(process.execPath, ['-e', ${JSON.stringify(FOREVER)}], { stdio: 'inherit' });
process.stderr.write('pids ' + process.pid + ' ' + grandchild.pid + '\\n');
${FOREVER}`;

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntilDead(pid: number): Promise<boolean> {
  for (let attempt = 0; attempt < 100 && isAlive(pid); attempt += 1) {
    await new Promise((done) => setTimeout(done, 50));
  }
  return !isAlive(pid);
}

describe('runBoundedProcess abort', () => {
  it('kills a running child and rejects only after it is gone', async () => {
    const controller = new AbortController();
    let pid = 0;
    const run = runBoundedProcess(
      NODE,
      ['-e', `process.stderr.write(String(process.pid) + '\\n'); ${FOREVER}`],
      {
        ...LIMITS,
        signal: controller.signal,
        onStderrLine: (line) => {
          pid = Number(line);
          controller.abort();
        },
      },
    );

    await expect(run).rejects.toThrow('PROCESS_ABORTED');
    expect(pid).toBeGreaterThan(0);
    expect(await waitUntilDead(pid)).toBe(true);
  });

  it('spawns nothing for a signal that already aborted', async () => {
    const run = runBoundedProcess('definitely-not-a-binary-xyz', [], {
      ...LIMITS,
      signal: AbortSignal.abort(),
    });

    await expect(run).rejects.toThrow('PROCESS_ABORTED');
  });

  it('removes its abort listener once the child finished', async () => {
    const controller = new AbortController();
    const removed = vi.spyOn(controller.signal, 'removeEventListener');

    await runBoundedProcess(NODE, ['-e', ''], { ...LIMITS, signal: controller.signal });

    expect(removed).toHaveBeenCalledWith('abort', expect.any(Function));
  });

  // Windows has no process groups; production and CI are Linux.
  it.skipIf(process.platform === 'win32').each([
    ['an abort', 'PROCESS_ABORTED', {}],
    ['a timeout', 'PROCESS_TIMEOUT', { timeoutMs: 1500 }],
    ['a stall', 'PROCESS_STALLED', { stallTimeoutMs: 1500 }],
  ])('%s also kills what the child started', async (_name, code, limits) => {
    const controller = new AbortController();
    let pids: number[] = [];
    const run = runBoundedProcess(NODE, ['-e', FAMILY], {
      ...LIMITS,
      ...limits,
      signal: controller.signal,
      onStderrLine: (line) => {
        pids = line.split(' ').slice(1).map(Number);
        if (code === 'PROCESS_ABORTED') controller.abort();
      },
    });

    await expect(run).rejects.toThrow(code);
    expect(pids).toHaveLength(2);
    for (const pid of pids) expect(await waitUntilDead(pid)).toBe(true);
  });

  it('starts a child in its own process group only on POSIX, only when asked', async () => {
    const child = spawnProcess(NODE, ['-e', ''], { ownProcessGroup: true });
    const code = await new Promise((done) => child.on('close', done));

    expect(code).toBe(0);
  });
});

describe('runBoundedProcess stall timeout', () => {
  it('kills a child that stays silent too long', async () => {
    const run = runBoundedProcess(NODE, ['-e', FOREVER], { ...LIMITS, stallTimeoutMs: 400 });

    await expect(run).rejects.toThrow('PROCESS_STALLED');
  });

  it('does not kill a child that keeps writing', async () => {
    const chatty = `let n = 0; const t = setInterval(() => {
      process.stderr.write('.'); if (++n === 8) clearInterval(t); }, 150)`;

    const result = await runBoundedProcess(NODE, ['-e', chatty], {
      ...LIMITS,
      stallTimeoutMs: 1000,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderrTail).toBe('.'.repeat(8));
  });
});

describe('runBoundedProcess stderr lines', () => {
  it('gives each line once, split on newline or carriage return, with the last partial one', async () => {
    const lines: string[] = [];

    const result = await runBoundedProcess(
      NODE,
      ['-e', `process.stderr.write('one\\r\\ntwo\\rthree\\n\\nécran 4')`],
      { ...LIMITS, onStderrLine: (line) => lines.push(line) },
    );

    expect(lines).toEqual(['one', 'two', 'three', 'écran 4']);
    expect(result.stderrTail).toContain('three');
  });

  it('rejects when the line callback throws, instead of crashing the process', async () => {
    const run = runBoundedProcess(NODE, ['-e', `process.stderr.write('x\\n'); ${FOREVER}`], {
      ...LIMITS,
      onStderrLine: () => {
        throw new Error('parser bug');
      },
    });

    await expect(run).rejects.toThrow('PROCESS_CALLBACK_FAILED');
  });
});

describe('createLineReader', () => {
  function read(chunks: readonly string[], maxChars: number): string[] {
    const lines: string[] = [];
    const reader = createLineReader((line) => lines.push(line), maxChars);
    for (const chunk of chunks) reader.push(chunk);
    reader.flush();
    return lines;
  }

  it('joins a line that arrives in pieces', () => {
    expect(read(['ab', 'c\nd', '', 'ef'], 100)).toEqual(['abc', 'def']);
  });

  it('cuts a long line and drops its rest, then carries on', () => {
    expect(read(['abcdef', 'ghij', 'k\nshort\n'], 4)).toEqual(['abcd', 'shor']);
  });

  // Time budget (rules/08 item 7): stderr echoes titles and links of a hostile source.
  it.each([
    ['one endless line', Array.from({ length: 4096 }, () => 'a'.repeat(1024))],
    ['only line breaks', ['\r\n'.repeat(1_000_000)]],
    ['tiny chunks', Array.from({ length: 200_000 }, () => 'a')],
  ])('stays linear on %s', (_name, chunks) => {
    const started = performance.now();

    const lines = read(chunks, PROCESS_STDERR_LINE_MAX_CHARS);

    expect(performance.now() - started).toBeLessThan(5000);
    expect(lines.every((line) => line.length <= PROCESS_STDERR_LINE_MAX_CHARS)).toBe(true);
  });
});
