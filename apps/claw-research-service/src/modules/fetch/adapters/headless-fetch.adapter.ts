import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Page,
  type Response as PageResponse,
  type Route,
} from 'patchright';

import {
  HEADLESS_BLOCKED_RESOURCE_TYPES,
  HEADLESS_BROWSER_CONNECT_TIMEOUT_MS,
  HEADLESS_BROWSER_ENDPOINT,
  HEADLESS_IDLE_WAIT_MS,
  HEADLESS_RENDER_MAX_BYTES,
  HEADLESS_RENDER_NAVIGATION_TIMEOUT_MS,
} from '../../../common/constants/headless-fetch.constants';
import {
  FETCH_MAX_CONTENT_LENGTH,
  FETCH_MAX_LINKS,
} from '../../../common/constants/fetch.constants';
import { resolvePinnedAddress } from '../../../common/utilities/dns-guard.utility';
import {
  readHeadlessBrowserRssMb,
  requestHeadlessBrowserRecycle,
} from '../../../common/utilities/headless-browser-control.utility';
import { assertSafeOutboundUrl } from '../../../common/utilities/url-safety.utility';
import { FetchStrategyKind } from '../../../generated/prisma';
import { researchSettingsRegistry } from '../../tunable-settings/settings/research.settings';
import { desktopChromeUserAgent } from '../utilities/browser-user-agent.utility';
import { extractPageContent } from '../utilities/page-content.utility';
import type { FetchStrategyAdapter } from './fetch-strategy-adapter.interface';
import type { FetchRequest, FetchResult } from '../types/fetch.types';

/**
 * Tier 3 (ADR-121, previously ADR-094): renders the page in a real headless
 * Chromium before extracting it, for pages whose content only exists after
 * their own JavaScript runs.
 *
 * Driven by Patchright, a drop-in fork of Playwright that removes the
 * automation tells (`Runtime.enable` leaks, `navigator.webdriver`, the
 * `HeadlessChrome` User-Agent is replaced below) that make some sites serve
 * a blank page to an obvious bot. Same API, same browser binary family.
 *
 * Chromium does NOT run in this process (TD-047, ADR-245 amendment). It runs in the
 * `research-browser` container, on a network that holds only this service and the
 * `scraper-egress` proxy, and this adapter connects to it. Whatever code the page
 * runs, including a socket it opens itself, has no route to an internal address,
 * the host or cloud metadata: the proxy refuses them on every hop, after resolving
 * the name itself. The checks below stay as early, readable refusals; they are no
 * longer what contains the browser. The tier never reaches a private host, an
 * allow-listed one included: the proxy has no allow-list.
 *
 * Every in-page request gets the same anti-SSRF check the top-level navigation
 * gets. One browser connection is shared across calls; each call gets its own
 * throwaway context, so no cookies survive.
 */
@Injectable()
export class HeadlessFetchAdapter implements FetchStrategyAdapter, OnModuleDestroy {
  readonly kind = FetchStrategyKind.HEADLESS_BROWSER;
  private readonly logger = new Logger(HeadlessFetchAdapter.name);
  private browserPromise: Promise<Browser> | null = null;
  private inFlight = 0;
  private pagesSinceRecycle = 0;
  private pagesSinceCheck = 0;
  private recycleDue = false;
  /** Set while the browser is being restarted: new pages wait for it. */
  private recycleGate: Promise<void> | null = null;
  private idleWaiters: Array<() => void> = [];

  constructor(private readonly settings: CachedSettingsReader) {}

  async fetchPage(request: FetchRequest): Promise<FetchResult> {
    const start = Date.now();
    await this.assertDestinationAllowed(request.url);

    await this.enter();
    let context: BrowserContext | null = null;
    try {
      context = await this.openContext();
      return await this.render(context, request, start);
    } finally {
      await this.closeContext(context);
      this.leave();
    }
  }

  private async render(
    context: BrowserContext,
    request: FetchRequest,
    start: number,
  ): Promise<FetchResult> {
    const page = await context.newPage();
    // Anything the site opens by itself (popup, window.open, target=_blank) is closed at once.
    context.on('page', (opened: Page) => {
      if (opened !== page) {
        void this.closeQuietly(opened.close());
      }
    });
    await page.route('**/*', (route) => this.guardInPageRequest(route));
    const timeoutMs = request.timeoutMs ?? HEADLESS_RENDER_NAVIGATION_TIMEOUT_MS;
    const response = await page.goto(request.url, { timeout: timeoutMs, waitUntil: 'load' });
    // A page that keeps a socket open never goes "idle"; waiting a bounded
    // moment for late XHR content is enough, and a timeout here is normal.
    await page
      .waitForLoadState('networkidle', { timeout: HEADLESS_IDLE_WAIT_MS })
      .catch(() => null);
    const finalUrl = page.url();
    await this.assertRedirectChainSafe(response, finalUrl);

    const html = await page.content();
    if (html.length > HEADLESS_RENDER_MAX_BYTES) {
      throw new Error(
        `Rendered page exceeds max size (${String(HEADLESS_RENDER_MAX_BYTES)} bytes)`,
      );
    }
    const extracted = extractPageContent(html, finalUrl);
    return {
      url: request.url,
      finalUrl,
      httpStatus: response?.status() ?? 200,
      mimeType: 'text/html',
      title: extracted.title,
      content: extracted.content.slice(0, FETCH_MAX_CONTENT_LENGTH),
      links: extracted.links.slice(0, FETCH_MAX_LINKS),
      byteSize: html.length,
      cacheHit: false,
      latencyMs: Date.now() - start,
      rawHtml: html,
      metadata: extracted.metadata,
      extraction: extracted.extraction,
      ...(extracted.siteAdapter === undefined ? {} : { siteAdapter: extracted.siteAdapter }),
      renderedWithHeadlessBrowser: true,
    };
  }

  /** A fresh context; if the shared connection is dead, one reconnect before the fetch fails. */
  private async openContext(): Promise<BrowserContext> {
    for (let attempt = 0; ; attempt += 1) {
      const browser = await this.getBrowser();
      try {
        return await browser.newContext({
          userAgent: desktopChromeUserAgent(browser.version()),
          acceptDownloads: false,
          serviceWorkers: 'block',
        });
      } catch (error: unknown) {
        this.browserPromise = null;
        if (attempt > 0) {
          throw error;
        }
      }
    }
  }

  /** Closes a context (and with it its page and every popup) within the bound; a stuck close asks for a restart. */
  private async closeContext(context: BrowserContext | null): Promise<void> {
    if (context === null) {
      return;
    }
    const closed = await this.closeQuietly(context.close());
    if (!closed) {
      this.recycleDue = true;
    }
  }

  private async closeQuietly(closing: Promise<unknown>): Promise<boolean> {
    const limitMs =
      this.settings.get(researchSettingsRegistry.settings.headlessCloseTimeoutSeconds) * 1_000;
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        closing,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new Error('close timed out'));
          }, limitMs);
        }),
      ]);
      return true;
    } catch (error: unknown) {
      this.logger.warn(`Headless page close did not finish: ${String(error)}`);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private async enter(): Promise<void> {
    while (this.recycleGate !== null) {
      await this.recycleGate;
    }
    this.inFlight += 1;
  }

  private leave(): void {
    this.inFlight -= 1;
    this.pagesSinceRecycle += 1;
    this.pagesSinceCheck += 1;
    if (this.inFlight === 0) {
      for (const wake of this.idleWaiters.splice(0)) {
        wake();
      }
    }
    if (this.recycleGate === null && this.shouldLookAtMemory()) {
      this.recycleGate = this.recycle().finally(() => {
        this.recycleGate = null;
      });
    }
  }

  private shouldLookAtMemory(): boolean {
    const every = this.settings.get(researchSettingsRegistry.settings.headlessRecycleAfterPages);
    return (
      this.recycleDue ||
      this.pagesSinceRecycle >= every ||
      this.pagesSinceCheck >= Math.ceil(every / 4)
    );
  }

  /**
   * Restarts Chromium when it is due: always at the page count (or after a stuck close), and early when its memory
   * is over the size setting, checked every quarter of the page count. Pages in flight finish first; new ones wait.
   */
  private async recycle(): Promise<void> {
    const settings = researchSettingsRegistry.settings;
    const every = this.settings.get(settings.headlessRecycleAfterPages);
    const maxRssMb = this.settings.get(settings.headlessRecycleRssMb);
    const force = this.recycleDue || this.pagesSinceRecycle >= every;
    this.pagesSinceCheck = 0;
    try {
      if (!force && (await readHeadlessBrowserRssMb()) < maxRssMb) {
        return;
      }
      if (this.inFlight > 0) {
        await new Promise<void>((resolve) => {
          this.idleWaiters.push(resolve);
        });
      }
      const browserPromise = this.browserPromise;
      this.browserPromise = null;
      await this.disconnect(browserPromise);
      const result = await requestHeadlessBrowserRecycle(force ? undefined : maxRssMb);
      this.logger.log(
        `Headless browser ${result.recycled ? 'restarted' : 'kept'} at ${String(result.rssMb)} MB after ${String(this.pagesSinceRecycle)} pages`,
      );
      this.pagesSinceRecycle = 0;
      this.recycleDue = false;
    } catch (error: unknown) {
      // A failed restart must not fail the pages waiting behind it; try again after the next quarter of pages.
      this.logger.warn(`Headless browser restart failed: ${String(error)}`);
      this.pagesSinceRecycle = 0;
      this.recycleDue = false;
    }
  }

  private async disconnect(browserPromise: Promise<Browser> | null): Promise<void> {
    if (browserPromise === null) {
      return;
    }
    await this.closeQuietly(browserPromise.then(async (browser) => browser.close()));
  }

  /**
   * Walks the navigation's redirect chain and the final URL through the SSRF
   * guard. The route handler already aborts unsafe requests it sees; this is
   * the second, independent check that nothing we are about to return came
   * from, or passed through, a host we would have refused.
   */
  private async assertRedirectChainSafe(
    response: PageResponse | null,
    finalUrl: string,
  ): Promise<void> {
    const urls = [finalUrl];
    let hop = response?.request().redirectedFrom() ?? null;
    while (hop !== null) {
      urls.push(hop.url());
      hop = hop.redirectedFrom();
    }
    for (const url of urls) {
      await this.assertDestinationAllowed(url);
    }
  }

  /**
   * The syntactic guard, then DNS: an early, readable refusal. The connection
   * itself is made by the egress proxy, which judges the address again.
   */
  private async assertDestinationAllowed(url: string): Promise<void> {
    const target = assertSafeOutboundUrl(url, { allowPrivateHosts: false });
    await resolvePinnedAddress(target.hostname, { allowPrivate: false });
  }

  private async guardInPageRequest(route: Route): Promise<void> {
    const request = route.request();
    if (HEADLESS_BLOCKED_RESOURCE_TYPES.has(request.resourceType())) {
      void route.abort();
      return;
    }
    try {
      await this.assertDestinationAllowed(request.url());
    } catch {
      this.logger.warn(`Blocked in-page request to unsafe target ${request.url()}`);
      void route.abort();
      return;
    }
    void route.continue();
  }

  private async getBrowser(): Promise<Browser> {
    this.browserPromise ??= this.connectBrowser();
    try {
      return await this.browserPromise;
    } catch (error: unknown) {
      this.browserPromise = null;
      throw error;
    }
  }

  private async connectBrowser(): Promise<Browser> {
    const browser = await chromium.connect(HEADLESS_BROWSER_ENDPOINT, {
      timeout: HEADLESS_BROWSER_CONNECT_TIMEOUT_MS,
    });
    // The container restarted or the connection dropped: connect again on the next page.
    browser.on('disconnected', () => {
      this.browserPromise = null;
    });
    return browser;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.browserPromise === null) {
      return;
    }
    const browser = await this.browserPromise;
    await browser.close();
  }
}
