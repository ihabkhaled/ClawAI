/* eslint-disable security/detect-non-literal-fs-filename -- a temp dir created by the spec itself */
// The download of a vendor link (ADR-302), with the request faked at the guard's edge: what is asked for, what is
// refused before a byte is read, and what is left on disk. The request itself is tested in
// highlight-fetch-request.spec.ts.

import type { IncomingMessage } from 'node:http';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { HighlightErrorCode } from '@claw/shared-types';
import { Logger } from '@nestjs/common';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightFetchFileAdapter } from '../adapters/highlight-fetch-file.adapter';
import { HighlightFetchDownloadManager } from '../managers/highlight-fetch-download.manager';
import { openHighlightFetch } from '../utilities/highlight-fetch-request.utility';
import { createMediaWorld } from './support/highlight-media-world';

vi.mock('../utilities/highlight-fetch-request.utility', () => ({ openHighlightFetch: vi.fn() }));

const open = vi.mocked(openHighlightFetch);
const LINK = 'https://syrax.fastsaver.io/dl/abc.mp4?sig=top-secret-signature';
const CAP = 1000n;

let world: Awaited<ReturnType<typeof createMediaWorld>>;
let directory = '';
let release = vi.fn();
let session = {
  url: 'http://127.0.0.1:9',
  stats: () => ({ overflowed: false }),
  close: vi.fn(),
};
let openRun = vi.fn();
let stopWatchdog = vi.fn();
let onWatch: (request: { stop: AbortController }) => void = () => {};
const watchdog = {
  start: vi.fn((request: { stop: AbortController }) => {
    onWatch(request);
    return Promise.resolve(stopWatchdog);
  }),
};

function reply(
  body: Readable | Buffer[],
  extra: Partial<{
    status: number;
    location: string | null;
    contentLength: bigint | null;
  }> = {},
) {
  return {
    status: 200,
    location: null,
    contentLength: null,
    body: (Array.isArray(body) ? Readable.from(body) : body) as unknown as IncomingMessage,
    release,
    ...extra,
  };
}

/** A body that never ends, and records whether anything read it. */
function silentBody(): { body: Readable; read: ReturnType<typeof vi.fn> } {
  const read = vi.fn();
  return { body: new Readable({ read }), read };
}

const request = (overrides: Record<string, unknown> = {}) => ({
  url: LINK,
  extension: 'mp4',
  targetDirectory: directory,
  maxBytes: CAP,
  timeoutMs: 60_000,
  generation: 3,
  ...overrides,
});
const manager = () =>
  new HighlightFetchDownloadManager(
    world.files,
    new HighlightFetchFileAdapter(),
    { openRun } as never,
    watchdog as never,
  );
const signal = new AbortController().signal;
const none = (): void => {};
const names = (): Promise<string[]> => readdir(directory);
const errorCode = async (work: Promise<unknown>): Promise<unknown> =>
  work.then(
    () => 'resolved',
    (error: unknown) => (error instanceof HighlightError ? error.code : error),
  );

beforeEach(async () => {
  world = await createMediaWorld();
  directory = await world.workspace.jobDirectory('job1');
  release = vi.fn();
  stopWatchdog = vi.fn();
  onWatch = () => {};
  session = { url: 'http://127.0.0.1:9', stats: () => ({ overflowed: false }), close: vi.fn() };
  openRun = vi.fn().mockResolvedValue(session);
  watchdog.start.mockClear();
  open.mockReset();
});
afterEach(async () => {
  await world.remove();
});

describe('a vendor link download', () => {
  it('writes the body to source.<ext>, marks it, and leaves nothing else behind', async () => {
    open.mockResolvedValue(reply([Buffer.from('abc'), Buffer.from('def')], { contentLength: 6n }));
    const progress = vi.fn();
    const path = await manager().download(request(), signal, progress);
    expect(path).toBe(join(directory, 'source.mp4'));
    expect(await readFile(path, 'utf8')).toBe('abcdef');
    expect(await names()).toEqual(['source.mp4', 'source.vendor']);
    expect(await manager().isFetched(directory)).toBe(true);
    expect(progress).toHaveBeenCalled();
    expect(release).toHaveBeenCalled();
    expect(session.close).toHaveBeenCalled();
    expect(stopWatchdog).toHaveBeenCalled();
    await manager().clearMark(directory);
    expect(await manager().isFetched(directory)).toBe(false);
  });

  it('remembers the picture heights whose file stopped early, across downloads, once each', async () => {
    expect(await manager().lowestIncompleteHeight(directory)).toBeNull();
    await manager().markIncomplete(directory, 720);
    await manager().markIncomplete(directory, 720);
    await manager().markIncomplete(directory, 480);
    await manager().markIncomplete(directory, 0);
    open.mockResolvedValue(reply([Buffer.from('abc')]));
    await manager().download(request(), signal, none);
    await manager().clearMark(directory);
    expect(await manager().lowestIncompleteHeight(directory)).toBe(480);
    expect(await names()).toEqual(['source.mp4', 'vendor-incomplete-480', 'vendor-incomplete-720']);
  });

  it('asks the guard for the wire cap of its own run, and the vendor host only', async () => {
    open.mockResolvedValue(reply([Buffer.from('abc')]));
    await manager().download(request(), signal, none);
    expect(openRun).toHaveBeenCalledWith(
      expect.objectContaining({ maxDownstreamBytes: expect.any(BigInt) }),
    );
    expect(open.mock.calls[0]?.[0]).toBe(session.url);
    expect(open.mock.calls[0]?.[1].hostname).toBe('syrax.fastsaver.io');
  });

  it('refuses a stated size above the cap before it reads a byte', async () => {
    const { body, read } = silentBody();
    open.mockResolvedValue(reply(body, { contentLength: CAP + 1n }));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    );
    expect(read).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalled();
    expect(await names()).toEqual([]);
  });

  it('stops at the cap while counting a body that stated no size', async () => {
    open.mockResolvedValue(reply([Buffer.alloc(600), Buffer.alloc(600)]));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    );
    expect(await names()).toEqual([]);
  });

  it('is too large when the guard counted more on the wire than its cap', async () => {
    session.stats = () => ({ overflowed: true });
    open.mockResolvedValue(null);
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE,
    );
  });

  it('is too large when the guard says so while the body streams', async () => {
    const { body } = silentBody();
    open.mockResolvedValue(reply(body));
    const work = manager().download(request(), signal, none);
    await vi.waitFor(() => expect(openRun).toHaveBeenCalled());
    const options = openRun.mock.calls[0]?.[0] as { onOverflow: () => void };
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    options.onOverflow();
    expect(await errorCode(work)).toBe(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
  });

  it('fails a body shorter than the size the server stated', async () => {
    open.mockResolvedValue(reply([Buffer.from('abc')], { contentLength: 10n }));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    );
    expect(await names()).toEqual([]);
  });

  it('fails an empty body', async () => {
    open.mockResolvedValue(reply([]));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    );
  });

  it('fails when the watchdog sees no new byte (a stall), with the watchdog reason', async () => {
    onWatch = ({ stop }) =>
      stop.abort(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED));
    const { body } = silentBody();
    open.mockResolvedValue(reply(body));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_STALLED,
    );
    expect(await names()).toEqual([]);
  });

  it('times out at the overall limit', async () => {
    const { body } = silentBody();
    open.mockResolvedValue(reply(body));
    expect(await errorCode(manager().download(request({ timeoutMs: 30 }), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_TIMEOUT,
    );
  });

  it('ends with the caller own abort, never a download code', async () => {
    const caller = new AbortController();
    const { body } = silentBody();
    open.mockResolvedValue(reply(body));
    const work = manager().download(request(), caller.signal, none);
    await vi.waitFor(() => expect(open).toHaveBeenCalled());
    caller.abort(new Error('lease lost'));
    expect(await errorCode(work)).toEqual(new Error('lease lost'));
    caller.abort();
  });

  it('turns a refused or broken connection into a failed source', async () => {
    open.mockResolvedValue(null);
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
    );
  });

  it.each([403, 404, 410, 500])(
    'fails when the link answers %i (an expired or a bad link)',
    async (status) => {
      open.mockResolvedValue(reply([], { status }));
      expect(await errorCode(manager().download(request(), signal, none))).toBe(
        HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED,
      );
      expect(release).toHaveBeenCalled();
    },
  );
});

describe('what is never asked for', () => {
  it.each([
    'http://syrax.fastsaver.io/a.mp4',
    'https://syrax.fastsaver.io:8443/a.mp4',
    'https://127.0.0.1/a.mp4',
    'https://evil.example.com/a.mp4',
    'https://user:pw@syrax.fastsaver.io/a.mp4',
    'file:///etc/passwd',
    'not a url',
  ])('refuses %s before any request', async (url) => {
    expect(await errorCode(manager().download(request({ url }), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    expect(open).not.toHaveBeenCalled();
    expect(openRun).not.toHaveBeenCalled();
  });

  it('refuses an extension the pipeline does not keep', async () => {
    expect(await errorCode(manager().download(request({ extension: 'exe' }), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    expect(open).not.toHaveBeenCalled();
  });
});

describe('redirects', () => {
  const redirect = (location: string | null, status = 302) => reply([], { status, location });

  it('follows one on the vendor domain, judged like the first address', async () => {
    open
      .mockResolvedValueOnce(redirect('/second/abc.mp4'))
      .mockResolvedValueOnce(reply([Buffer.from('ok')]));
    await manager().download(request(), signal, none);
    expect(open.mock.calls.map(([, url]) => url.href)).toEqual([
      LINK,
      'https://syrax.fastsaver.io/second/abc.mp4',
    ]);
    expect(release).toHaveBeenCalledTimes(2);
  });

  it('follows the vendor 307 to its download worker host (the 360p answer seen on production)', async () => {
    open
      .mockResolvedValueOnce(redirect('https://yt1s-worker-2.dlsrv.online/f/abc.mp4?sig=x', 307))
      .mockResolvedValueOnce(reply([Buffer.from('ok')]));
    await manager().download(request(), signal, none);
    expect(open.mock.calls[1]?.[1].hostname).toBe('yt1s-worker-2.dlsrv.online');
  });

  it('logs the refused host only, never the signed path', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    open.mockResolvedValueOnce(redirect('https://evil.example.com/a.mp4?sig=top-secret-signature'));
    await errorCode(manager().download(request(), signal, none));
    const lines = warn.mock.calls.map(([line]) => String(line));
    expect(lines).toContain('vendor link redirect refused to=https://evil.example.com');
    expect(lines.join('\n')).not.toContain('top-secret-signature');
    warn.mockRestore();
  });

  it.each([
    'https://evil.example.com/a.mp4',
    'https://dlsrv.online.evil.test/a.mp4',
    'https://evildlsrv.online/a.mp4',
    'https://rr1.googlevideo.com/videoplayback',
    'http://syrax.fastsaver.io/a.mp4',
    'https://syrax.fastsaver.io:8443/a.mp4',
    'https://10.0.0.1/a.mp4',
  ])('refuses a redirect to %s', async (location) => {
    open.mockResolvedValueOnce(redirect(location));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('refuses a redirect with no Location', async () => {
    open.mockResolvedValueOnce(redirect(null));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
  });

  it('follows at most two', async () => {
    open.mockImplementation(() => Promise.resolve(redirect('/again')));
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED,
    );
    expect(open).toHaveBeenCalledTimes(3);
  });
});

describe('the work folder', () => {
  it('removes a folder an earlier run left and a stale marker, before it starts', async () => {
    const stale = join(directory, 'download.part-1');
    await mkdir(stale);
    await writeFile(join(stale, 'media.mp4'), 'half');
    await writeFile(join(directory, 'source.vendor'), '');
    open.mockResolvedValue(null);
    await errorCode(manager().download(request(), signal, none));
    expect(await names()).toEqual([]);
  });

  it('fails as a full disk when the work folder cannot be made', async () => {
    // A link or a file where the folder goes: the adapter answers false.
    vi.spyOn(world.files, 'ensureDirectory').mockResolvedValue(false);
    expect(await errorCode(manager().download(request(), signal, none))).toBe(
      HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE,
    );
  });

  it('never writes into a file that exists (create-new only)', async () => {
    const sink = new HighlightFetchFileAdapter();
    const path = join(directory, 'taken.mp4');
    await writeFile(path, 'x');
    await expect(sink.openNew(path)).rejects.toMatchObject({ code: 'EEXIST' });
    await expect(sink.createEmpty(path)).rejects.toMatchObject({ code: 'EEXIST' });
  });
});
