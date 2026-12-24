import { tmpdir } from 'node:os';

import { ToolStatus } from '../enums/tool-status.enum';
import { limitedCommand, runProcess, toolEnvironment } from '../process/run-process.utility';

const base = { command: process.execPath, cwd: tmpdir(), timeoutMs: 10_000 };
const script = (code: string, ...args: string[]): string[] => ['-e', code, ...args];

describe('runProcess', () => {
  it('passes hostile arguments through as literal text, with no shell', async () => {
    const hostile = '"; rm -rf / $(id) `id` | cat & %PATH%';
    const result = await runProcess({
      ...base,
      args: script('process.stdout.write(process.argv[1])', hostile),
    });
    expect(result.status).toBe(ToolStatus.OK);
    expect(result.stdout.toString()).toBe(hostile);
  });

  it('gives the child none of the worker environment', async () => {
    process.env['CLAW_TEST_SECRET'] = 'x';
    const result = await runProcess({
      ...base,
      args: script('process.stdout.write(String(process.env.CLAW_TEST_SECRET))'),
    });
    delete process.env['CLAW_TEST_SECRET'];
    expect(result.stdout.toString()).toBe('undefined');
    expect(toolEnvironment('/s', { PATH: '/bin', DATABASE_URL: 'x' })).not.toHaveProperty(
      'DATABASE_URL',
    );
  });

  it('kills a tool that runs too long', async () => {
    const result = await runProcess({
      ...base,
      timeoutMs: 500,
      args: script('setInterval(()=>{},1000)'),
    });
    expect(result.status).toBe(ToolStatus.TIMED_OUT);
  });

  it('kills a tool that floods stdout', async () => {
    const result = await runProcess({
      ...base,
      maxStdoutBytes: 1000,
      args: script('for(;;)process.stdout.write("a".repeat(65536))'),
    });
    expect(result.status).toBe(ToolStatus.OUTPUT_LIMIT);
  });

  it('caps stderr', async () => {
    const result = await runProcess({
      ...base,
      maxStderrBytes: 100,
      args: script('process.stderr.write("e".repeat(100000));process.exitCode=3'),
    });
    expect(result.status).toBe(ToolStatus.FAILED);
    expect(result.exitCode).toBe(3);
    expect(result.stderr.length).toBeLessThanOrEqual(100);
  });

  it('stops on abort and never starts after one', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 300);
    const args = script('setInterval(()=>{},1000)');
    const running = await runProcess({ ...base, args, signal: controller.signal });
    expect(running.status).toBe(ToolStatus.ABORTED);
    const late = await runProcess({ ...base, args, signal: controller.signal });
    expect(late.status).toBe(ToolStatus.ABORTED);
  });

  it('reports a missing program without throwing', async () => {
    const result = await runProcess({ ...base, command: 'claw-no-such-tool', args: [] });
    expect([ToolStatus.SPAWN_FAILED, ToolStatus.FAILED]).toContain(result.status);
  });

  it('asks the kernel for memory, CPU and file caps on Linux only', () => {
    const request = { ...base, args: ['-i', 'x'], maxMemoryBytes: 1000, maxFileBytes: 500 };
    const linux = limitedCommand(request, 'linux');
    expect(linux.command).toBe('prlimit');
    expect(linux.args).toEqual(
      expect.arrayContaining(['--data=1000', '--fsize=500', '--cpu=40', '--core=0', '--']),
    );
    expect(linux.args.slice(-3)).toEqual([process.execPath, '-i', 'x']);
    expect(limitedCommand(request, 'win32').command).toBe(process.execPath);
  });

  it('hands a password over standard input, where no argument or variable shows it', async () => {
    const secret = 'correct horse';
    const echo = `process.stdin.on('data',(d)=>process.stdout.write(d));`;
    const show = `process.stdout.write(process.argv.join()+JSON.stringify(process.env));`;
    const read = await runProcess({ ...base, args: script(echo), stdin: secret });
    expect(read.stdout.toString()).toBe(secret);
    const seen = await runProcess({ ...base, args: script(show), stdin: secret });
    expect(seen.status).toBe(ToolStatus.OK);
    expect(seen.stdout.toString()).not.toContain(secret);
  });

  it('survives a tool that never reads what it is given', async () => {
    const result = await runProcess({
      ...base,
      args: script('process.exitCode=2'),
      stdin: 'x'.repeat(5_000_000),
    });
    expect(result).toMatchObject({ status: ToolStatus.FAILED, exitCode: 2 });
  });

  it('keeps an OpenMP tool to one thread', () => {
    expect(toolEnvironment('/s', {})).toMatchObject({ OMP_THREAD_LIMIT: '1' });
  });
});
