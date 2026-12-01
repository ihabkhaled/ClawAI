import { type Mock, vi } from 'vitest';
import { AppConfig } from '../../../../app/config/app.config';
import { researchEgressProxy } from '../../../../common/utilities/research-egress-proxy.utility';
import { HeadlessFetchAdapter } from '../headless-fetch.adapter';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn() },
}));
vi.mock('patchright', () => ({
  chromium: { launch: vi.fn() },
}));

type RouteHandler = (route: {
  request: () => { url: () => string; resourceType: () => string };
  abort: () => Promise<void>;
  continue: () => Promise<void>;
}) => Promise<void>;

const { chromium } = (await vi.importMock('patchright')) as {
  chromium: { launch: Mock };
};

/**
 * `chromium.launch` is mocked entirely — this suite proves the adapter's OWN
 * logic (one browser shared across calls, extraction reuses `extractHtml`,
 * every in-page request goes through the same anti-SSRF check the top-level
 * navigation gets), not Playwright's own behavior.
 */
describe('HeadlessFetchAdapter.fetchPage', () => {
  const appConfigGet = AppConfig.get as Mock;
  let adapter: HeadlessFetchAdapter;
  let newContextMock: Mock;
  let closeContextMock: Mock;
  let closeBrowserMock: Mock;
  let routeHandler: RouteHandler | null;
  let gotoMock: Mock;
  let urlMock: Mock;
  let contentMock: Mock;

  beforeEach(() => {
    vi.clearAllMocks();
    appConfigGet.mockReturnValue({ RESEARCH_DOMAIN_ALLOWLIST: [] });
    routeHandler = null;

    gotoMock = vi.fn().mockResolvedValue({
      status: () => 200,
      request: () => ({ redirectedFrom: () => null }),
    });
    urlMock = vi.fn().mockReturnValue('https://example.com/');
    contentMock = vi
      .fn()
      .mockResolvedValue(
        '<html><head><title>Rendered</title></head><body><p>Rendered content here</p></body></html>',
      );
    const fakePage = {
      route: vi.fn((_pattern: string, handler: RouteHandler) => {
        routeHandler = handler;
        return Promise.resolve();
      }),
      goto: gotoMock,
      url: urlMock,
      content: contentMock,
      waitForLoadState: vi.fn().mockResolvedValue(undefined),
    };
    closeContextMock = vi.fn().mockResolvedValue(undefined);
    newContextMock = vi.fn().mockResolvedValue({
      newPage: vi.fn().mockResolvedValue(fakePage),
      close: closeContextMock,
    });
    closeBrowserMock = vi.fn().mockResolvedValue(undefined);
    chromium.launch.mockResolvedValue({
      newContext: newContextMock,
      close: closeBrowserMock,
      version: () => '140.0.0.0',
    });
    adapter = new HeadlessFetchAdapter();
  });

  it('starts Chromium behind the pinned egress proxy, loopback included (ADR-245)', async () => {
    await adapter.fetchPage({ url: 'https://example.com/' });

    const [options] = chromium.launch.mock.calls[0] as [
      { proxy: { server: string; bypass: string }; args: string[] },
    ];
    expect(options.proxy.server).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/u);
    expect(options.proxy.bypass).toBe('<-loopback>');
    expect(options.args).toContain('--force-webrtc-ip-handling-policy=disable_non_proxied_udp');
  });

  it('launches nothing when the proxy cannot start', async () => {
    const original = researchEgressProxy.url;
    researchEgressProxy.url = (): Promise<string> => Promise.reject(new Error('no proxy'));

    await expect(adapter.fetchPage({ url: 'https://example.com/' })).rejects.toThrow('no proxy');
    expect(chromium.launch).not.toHaveBeenCalled();
    researchEgressProxy.url = original;
  });

  it('renders the page and extracts its content', async () => {
    const result = await adapter.fetchPage({ url: 'https://example.com/' });

    expect(result.title).toBe('Rendered');
    expect(result.content).toContain('Rendered content here');
    expect(result.renderedWithHeadlessBrowser).toBe(true);
    expect(result.finalUrl).toBe('https://example.com/');
  });

  it('launches the browser only once across multiple fetches', async () => {
    await adapter.fetchPage({ url: 'https://example.com/a' });
    await adapter.fetchPage({ url: 'https://example.com/b' });

    expect(chromium.launch).toHaveBeenCalledTimes(1);
    expect(newContextMock).toHaveBeenCalledTimes(2);
  });

  it('closes the browser context even when navigation throws', async () => {
    gotoMock.mockRejectedValue(new Error('navigation timeout'));

    await expect(adapter.fetchPage({ url: 'https://example.com/' })).rejects.toThrow(
      'navigation timeout',
    );
    expect(closeContextMock).toHaveBeenCalledTimes(1);
  });

  it('refuses a private-host URL before opening a browser context', async () => {
    await expect(adapter.fetchPage({ url: 'http://127.0.0.1:8080/' })).rejects.toThrow(
      /private\/loopback/u,
    );
    expect(newContextMock).not.toHaveBeenCalled();
  });

  it('closes the shared browser on module destroy', async () => {
    await adapter.fetchPage({ url: 'https://example.com/' });
    await adapter.onModuleDestroy();

    expect(closeBrowserMock).toHaveBeenCalledTimes(1);
  });

  it('aborts an in-page request to a private host the page itself tries to reach', async () => {
    await adapter.fetchPage({ url: 'https://example.com/' });
    expect(routeHandler).not.toBeNull();

    const abort = vi.fn().mockResolvedValue(undefined);
    const continueRoute = vi.fn().mockResolvedValue(undefined);
    await routeHandler?.({
      request: () => ({
        url: () => 'http://169.254.169.254/latest/meta-data/',
        resourceType: () => 'fetch',
      }),
      abort,
      continue: continueRoute,
    });

    expect(abort).toHaveBeenCalledTimes(1);
    expect(continueRoute).not.toHaveBeenCalled();
  });

  it('allows an in-page request to a safe public host', async () => {
    await adapter.fetchPage({ url: 'https://example.com/' });

    const abort = vi.fn().mockResolvedValue(undefined);
    const continueRoute = vi.fn().mockResolvedValue(undefined);
    await routeHandler?.({
      request: () => ({ url: () => 'https://example.com/api/data', resourceType: () => 'xhr' }),
      abort,
      continue: continueRoute,
    });

    expect(continueRoute).toHaveBeenCalledTimes(1);
    expect(abort).not.toHaveBeenCalled();
  });

  it('aborts an image/media/font/stylesheet request regardless of host safety', async () => {
    await adapter.fetchPage({ url: 'https://example.com/' });

    const abort = vi.fn().mockResolvedValue(undefined);
    const continueRoute = vi.fn().mockResolvedValue(undefined);
    await routeHandler?.({
      request: () => ({ url: () => 'https://example.com/logo.png', resourceType: () => 'image' }),
      abort,
      continue: continueRoute,
    });

    expect(abort).toHaveBeenCalledTimes(1);
    expect(continueRoute).not.toHaveBeenCalled();
  });

  it('re-checks the final URL after navigation, not just the requested one', async () => {
    urlMock.mockReturnValue('http://127.0.0.1:9999/internal');

    await expect(adapter.fetchPage({ url: 'https://example.com/' })).rejects.toThrow(
      /private\/loopback/u,
    );
  });

  it('checks every hop of the navigation redirect chain, not only the ends', async () => {
    const middleHop = { url: () => 'http://169.254.169.254/latest', redirectedFrom: () => null };
    gotoMock.mockResolvedValue({
      status: () => 200,
      request: () => ({ redirectedFrom: () => middleHop }),
    });

    await expect(adapter.fetchPage({ url: 'https://example.com/' })).rejects.toThrow();
  });

  it('presents a desktop Chrome User-Agent, not HeadlessChrome', async () => {
    await adapter.fetchPage({ url: 'https://example.com/' });

    const [options] = newContextMock.mock.calls[0] as [{ userAgent: string }];
    expect(options.userAgent).toContain('Chrome/140.0.0.0');
    expect(options.userAgent).not.toContain('Headless');
  });
});
