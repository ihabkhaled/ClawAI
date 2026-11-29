import { afterEach, describe, expect, it, vi } from 'vitest';

import { childEnvironment, runBoundedProcess } from '../process.utility';

// yt-dlp and ffmpeg read untrusted pages and media: they must never see the service's secrets.
describe('child tool environment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('keeps only allow-listed variables', () => {
    expect(
      childEnvironment({
        PATH: '/usr/bin',
        HOME: '/home/node',
        JWT_SECRET: 'x',
        DATABASE_URL: 'y',
      }),
    ).toEqual({ PATH: '/usr/bin', HOME: '/home/node' });
  });

  // NO_PROXY makes a tool (yt-dlp's ffmpeg downloader) skip the egress proxy for the hosts it lists.
  it('never hands a tool a proxy bypass list, in either spelling', () => {
    expect(
      childEnvironment({
        PATH: '/usr/bin',
        HTTPS_PROXY: 'http://127.0.0.1:1',
        NO_PROXY: 'redis,pg-live',
        no_proxy: '*',
      }),
    ).toEqual({ PATH: '/usr/bin', HTTPS_PROXY: 'http://127.0.0.1:1' });
  });

  it('a real child process does not receive a service secret', async () => {
    vi.stubEnv('INTER_SERVICE_AUTH_TOKEN', `fake-${String(Date.now())}`);
    const result = await runBoundedProcess(
      process.execPath,
      ['-e', 'process.stdout.write(Object.keys(process.env).join(","))'],
      { timeoutMs: 20_000, maxOutputBytes: 65_536 },
    );
    const names = result.stdout.toString('utf8').split(',');
    expect(names).not.toContain('INTER_SERVICE_AUTH_TOKEN');
    expect(names.map((name) => name.toUpperCase())).toContain('PATH');
  });
});
