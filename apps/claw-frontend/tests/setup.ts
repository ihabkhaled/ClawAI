import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// Next installs globalThis.AsyncLocalStorage the first time its server code loads and never again. A reused
// worker must have it from the start, or a later file could load Next code that picked the stub instead.
import 'next/dist/server/node-environment-baseline';

// jsdom does not ship ResizeObserver. Hooks like use-rich-prompt-textarea
// (which latches manual textarea resize via ResizeObserver) instantiate one
// on mount; without this polyfill every test that mounts such a hook throws
// `ResizeObserver is not defined` in a passive-effect handler.
class ResizeObserverPolyfill {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = ResizeObserverPolyfill as unknown as typeof ResizeObserver;
}

// jsdom does not implement scrollIntoView. cmdk (the ModelPicker search
// combobox's Command primitive) calls it on every item whenever the
// highlighted/selected item changes; without this polyfill any test that
// opens a ModelPicker throws `scrollIntoView is not a function`.
if (typeof Element.prototype.scrollIntoView === 'undefined') {
  Element.prototype.scrollIntoView = (): void => {};
}

// jsdom does not implement pointer capture. Radix's Select opens/dismisses
// via setPointerCapture/hasPointerCapture/releasePointerCapture on the
// triggered element; without these polyfills any test that opens a Radix
// Select through a real userEvent.click throws
// `target.hasPointerCapture is not a function`.
if (typeof Element.prototype.hasPointerCapture === 'undefined') {
  Element.prototype.hasPointerCapture = (): boolean => false;
}
if (typeof Element.prototype.setPointerCapture === 'undefined') {
  Element.prototype.setPointerCapture = (): void => {};
}
if (typeof Element.prototype.releasePointerCapture === 'undefined') {
  Element.prototype.releasePointerCapture = (): void => {};
}

// The served provider kinds (GET /research/search-providers/kinds) need a QueryClient and a server. Every
// component that names a provider reads them through these hooks, so specs get the catalogue as research-service
// serves it today; the hooks' own spec loads the real module with vi.importActual.
vi.mock('@/hooks/research/use-research-provider-kinds', () => {
  const served = [
    ['EXA', 'Exa', 'Exa', 'https://api.exa.ai', 'REQUIRED'],
    ['FIRECRAWL', 'Firecrawl', 'Firecrawl', 'https://api.firecrawl.dev', 'REQUIRED'],
    ['BRAVE', 'Brave', 'Brave', 'https://api.search.brave.com', 'REQUIRED'],
    ['SERPAPI', 'Google / SerpAPI', 'SerpApi', 'https://serpapi.com', 'REQUIRED'],
    ['TAVILY', 'Tavily', 'Tavily', 'https://api.tavily.com', 'REQUIRED'],
    ['OLLAMA_WEB', 'Ollama Web', 'Ollama', 'https://ollama.com', 'OPTIONAL'],
    ['SEARXNG', 'SearXNG', 'SearXNG', 'https://searx.example.com', 'OPTIONAL'],
    ['GENERIC_HTTP', 'Generic HTTP', 'HTTP', '', 'OPTIONAL'],
  ].map(([kind, label, brand, defaultBaseUrl, key]) => ({
    kind,
    label,
    brand,
    purpose: 'SEARCH',
    defaultBaseUrl,
    key,
    fields: [],
    engines: [],
  }));
  return {
    useResearchProviderKinds: () => ({ kinds: served, isLoading: false }),
    useResearchProviderKindDetails: () => ({ kinds: served, isLoading: false }),
  };
});

// jsdom has no layout, so the real Virtuoso measures a 0px viewport and renders
// nothing. Default to a stand-in that renders EVERY item through itemContent,
// which is what the picker and list tests assert against. A test that needs the
// real wiring (virtualized-messages) mocks '@/lib/virtuoso' itself.
vi.mock('@/lib/virtuoso', async () => {
  const { createElement, forwardRef, useImperativeHandle } = await import('react');
  type MockProps = {
    data?: readonly unknown[];
    itemContent?: (index: number, item: unknown) => unknown;
    computeItemKey?: (index: number, item: unknown) => string;
  };
  const Virtuoso = forwardRef<unknown, MockProps>((props, ref) => {
    useImperativeHandle(ref, () => ({
      scrollIntoView: () => undefined,
      scrollToIndex: () => undefined,
    }));
    return createElement(
      'div',
      { 'data-testid': 'virtuoso-mock' },
      (props.data ?? []).map((item, index) =>
        createElement(
          'div',
          { key: props.computeItemKey ? props.computeItemKey(index, item) : index },
          props.itemContent?.(index, item) as never,
        ),
      ),
    );
  });
  return { Virtuoso };
});

// jsdom does not implement this; components that follow the newest content call it.
if (typeof Element.prototype.scrollIntoView !== 'function') {
  Element.prototype.scrollIntoView = () => undefined;
}
// No media query matches unless a spec says otherwise. Always replaced: jsdom 31.3 answers queries itself
// against its 1024px window, which would silently turn every spec into a desktop one.
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  addListener: () => undefined,
  removeListener: () => undefined,
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;
