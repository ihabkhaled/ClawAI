import { type Mock, vi } from 'vitest';
import type { CachedSettingsReader } from '@claw/shared-settings';

import { HeadlessFetchAdapter } from '../headless-fetch.adapter';

vi.mock('patchright', () => ({ chromium: { connect: vi.fn() } }));
vi.mock('../../../../common/utilities/headless-browser-control.utility', () => ({
  readHeadlessBrowserRssMb: vi.fn(),
  requestHeadlessBrowserRecycle: vi.fn(),
}));

const { chromium } = (await vi.importMock('patchright')) as { chromium: { connect: Mock } };
const control = (await vi.importMock(
  '../../../../common/utilities/headless-browser-control.utility',
)) as { readHeadlessBrowserRssMb: Mock; requestHeadlessBrowserRecycle: Mock };

const SETTINGS: Record<string, number> = {
  'research.headless.recycleAfterPages': 4,
  'research.headless.recycleRssMb': 1000,
  'research.headless.closeTimeoutSeconds': 1,
};
const settings = {
  get: (definition: { key: string; default: number }) =>
    SETTINGS[definition.key] ?? definition.default,
} as unknown as CachedSettingsReader;

const URL_OK = 'https://example.com/';

/** Leak fix (2026-12-18): every path closes context and page, popups die, Chromium is restarted before it fills the cap. */
describe('HeadlessFetchAdapter memory guard', () => {
  let adapter: HeadlessFetchAdapter;
  let contextClose: Mock;
  let pageGoto: Mock;
  let newContext: Mock;
  let browserClose: Mock;
  let contextListeners: Record<string, (value: unknown) => void>;
  let disconnected: (() => void) | null;

  beforeEach(() => {
    vi.clearAllMocks();
    contextListeners = {};
    disconnected = null;
    pageGoto = vi.fn().mockResolvedValue({
      status: () => 200,
      request: () => ({ redirectedFrom: () => null }),
    });
    const page = {
      route: vi.fn().mockResolvedValue(undefined),
      goto: pageGoto,
      url: vi.fn().mockReturnValue(URL_OK),
      content: vi.fn().mockResolvedValue('<html><body><p>Some text</p></body></html>'),
      waitForLoadState: vi.fn().mockResolvedValue(undefined),
    };
    contextClose = vi.fn().mockResolvedValue(undefined);
    newContext = vi.fn().mockImplementation(() =>
      Promise.resolve({
        newPage: vi.fn().mockResolvedValue(page),
        close: contextClose,
        on: vi.fn((event: string, listener: (value: unknown) => void) => {
          contextListeners[event] = listener;
        }),
      }),
    );
    browserClose = vi.fn().mockResolvedValue(undefined);
    chromium.connect.mockImplementation(() =>
      Promise.resolve({
        newContext,
        close: browserClose,
        version: () => '140.0.0.0',
        on: vi.fn((_event: string, handler: () => void) => {
          disconnected = handler;
        }),
      }),
    );
    control.readHeadlessBrowserRssMb.mockResolvedValue(100);
    control.requestHeadlessBrowserRecycle.mockResolvedValue({ recycled: true, rssMb: 900 });
    adapter = new HeadlessFetchAdapter(settings);
  });

  it('closes the context after a successful page', async () => {
    await adapter.fetchPage({ url: URL_OK });
    expect(contextClose).toHaveBeenCalledTimes(1);
  });

  it('closes the context after a navigation timeout', async () => {
    pageGoto.mockRejectedValue(new Error('Timeout 15000ms exceeded'));
    await expect(adapter.fetchPage({ url: URL_OK })).rejects.toThrow('Timeout');
    expect(contextClose).toHaveBeenCalledTimes(1);
  });

  it('closes the context after any thrown error, and a failing close does not hide it', async () => {
    pageGoto.mockRejectedValue(new Error('net::ERR_ABORTED'));
    contextClose.mockRejectedValue(new Error('Target closed'));
    await expect(adapter.fetchPage({ url: URL_OK })).rejects.toThrow('ERR_ABORTED');
    expect(contextClose).toHaveBeenCalledTimes(1);
  });

  it('does not wait for ever on a close that never answers, and asks for a restart', async () => {
    vi.useFakeTimers();
    try {
      contextClose.mockReturnValue(new Promise(vi.fn()));
      const done = adapter.fetchPage({ url: URL_OK });
      await vi.advanceTimersByTimeAsync(1_500);
      await expect(done).resolves.toMatchObject({ renderedWithHeadlessBrowser: true });
      await vi.advanceTimersByTimeAsync(1_500);
      expect(control.requestHeadlessBrowserRecycle).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens contexts with downloads and service workers off', async () => {
    await adapter.fetchPage({ url: URL_OK });
    expect(newContext.mock.calls[0]?.[0]).toMatchObject({
      acceptDownloads: false,
      serviceWorkers: 'block',
    });
  });

  it('closes a popup the site opens, and leaves the main page alone', async () => {
    await adapter.fetchPage({ url: URL_OK });
    const popup = { close: vi.fn().mockResolvedValue(undefined) };
    contextListeners.page?.(popup);
    expect(popup.close).toHaveBeenCalledTimes(1);
  });

  it('restarts Chromium after the configured number of pages, and counts again from zero', async () => {
    for (let i = 0; i < 3; i += 1) {
      await adapter.fetchPage({ url: URL_OK });
    }
    expect(control.requestHeadlessBrowserRecycle).not.toHaveBeenCalled();
    await adapter.fetchPage({ url: URL_OK });
    await adapter.fetchPage({ url: URL_OK });
    expect(control.requestHeadlessBrowserRecycle).toHaveBeenCalledTimes(1);
    expect(control.requestHeadlessBrowserRecycle).toHaveBeenCalledWith(undefined);
    expect(browserClose).toHaveBeenCalledTimes(1);
    expect(chromium.connect).toHaveBeenCalledTimes(2);
  });

  it('restarts early when the browser memory is over the size setting', async () => {
    control.readHeadlessBrowserRssMb.mockResolvedValue(1500);
    await adapter.fetchPage({ url: URL_OK });
    await adapter.fetchPage({ url: URL_OK });
    expect(control.requestHeadlessBrowserRecycle).toHaveBeenCalledWith(1000);
  });

  it('keeps the browser when its memory is under the size setting', async () => {
    await adapter.fetchPage({ url: URL_OK });
    await adapter.fetchPage({ url: URL_OK });
    expect(control.readHeadlessBrowserRssMb).toHaveBeenCalled();
    expect(control.requestHeadlessBrowserRecycle).not.toHaveBeenCalled();
  });

  it('lets pages in flight finish before the restart, and holds new pages until it is done', async () => {
    let releaseSlow: () => void = vi.fn();
    const order: string[] = [];
    pageGoto.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          releaseSlow = () => {
            order.push('slow done');
            resolve({ status: () => 200, request: () => ({ redirectedFrom: () => null }) });
          };
        }),
    );
    control.requestHeadlessBrowserRecycle.mockImplementation(() => {
      order.push('recycle');
      return Promise.resolve({ recycled: true, rssMb: 900 });
    });
    const slow = adapter.fetchPage({ url: URL_OK });
    await vi.waitFor(() => {
      expect(pageGoto).toHaveBeenCalledTimes(1);
    });
    for (let i = 0; i < 4; i += 1) {
      await adapter.fetchPage({ url: URL_OK });
    }
    expect(control.requestHeadlessBrowserRecycle).not.toHaveBeenCalled();
    releaseSlow();
    await slow;
    await vi.waitFor(() => {
      expect(order).toEqual(['slow done', 'recycle']);
    });
  });

  it('connects again after the browser disconnected, and retries a dead connection once', async () => {
    await adapter.fetchPage({ url: URL_OK });
    newContext.mockRejectedValueOnce(new Error('Browser has been closed'));
    await adapter.fetchPage({ url: URL_OK });
    expect(chromium.connect).toHaveBeenCalledTimes(2);
    disconnected?.();
    await adapter.fetchPage({ url: URL_OK });
    expect(chromium.connect).toHaveBeenCalledTimes(3);
  });

  it('does not fail a page because the restart request failed', async () => {
    control.requestHeadlessBrowserRecycle.mockRejectedValue(new Error('control down'));
    for (let i = 0; i < 5; i += 1) {
      await expect(adapter.fetchPage({ url: URL_OK })).resolves.toBeDefined();
    }
  });
});
