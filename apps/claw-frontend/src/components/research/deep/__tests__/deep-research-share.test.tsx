import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AnalyticsHead } from '@/components/analytics/analytics-head';
import { AnalyticsNoscript } from '@/components/analytics/analytics-noscript';
import { DeepResearchReportPanel } from '@/components/research/deep/deep-research-report-panel';
import { DeepResearchShareDialog } from '@/components/research/deep/deep-research-share-dialog';
import { DeepResearchSharedView } from '@/components/research/deep/deep-research-shared-view';
import { Locale } from '@/enums/locale.enum';
import { LocaleProvider } from '@/lib/i18n';
import { en } from '@/lib/i18n/locales/en';
import { proxy } from '@/proxy';
import { deepResearchReportRepository } from '@/repositories/research/deep-research-report.repository';
import { deepResearchShareRepository } from '@/repositories/research/deep-research-share.repository';

const requestHeaders = vi.hoisted(() => new Map<string, string>());
vi.mock('next/headers', () => ({
  headers: async () => requestHeaders,
  cookies: async () => new Map(),
}));
vi.mock('@/lib/analytics/analytics-config', () => ({
  getAnalyticsConfig: () => ({ gtmContainerId: 'GTM-TEST', gaMeasurementId: null }),
}));

const TOKEN = 't'.repeat(43);

const renderView = (): void => {
  render(
    <LocaleProvider initialLocale={Locale.EN} initialDictionary={en}>
      <QueryClientProvider client={new QueryClient()}>
        <DeepResearchSharedView />
      </QueryClientProvider>
    </LocaleProvider>,
  );
};

afterEach(() => {
  requestHeaders.clear();
  window.location.hash = '';
  vi.unstubAllGlobals();
});

describe('the shared report page', () => {
  it('sends the fragment token in a body, without credentials, and renders model HTML as text', async () => {
    const answer = {
      state: 'finished',
      reportMarkdown: '# Findings\n\n<img src=x onerror=alert(1)>',
      pagesRead: 2,
      sourcesFound: 3,
      sources: [
        { url: 'https://example.org/a', host: 'example.org', title: null, citationIndex: 1 },
      ],
      expiresAt: null,
      edited: false,
    };
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    window.location.hash = TOKEN;
    renderView();

    expect(await screen.findByText('Findings')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).not.toContain(TOKEN);
    expect(init.body).toBe(JSON.stringify({ token: TOKEN }));
    expect(init.credentials).toBe('omit');
    expect(JSON.stringify(init.headers)).not.toContain('Authorization');
    expect(screen.getByText(en.deepResearchShare.aiNote)).toBeInTheDocument();
    expect(screen.queryByText(en.deepResearchShare.editedNote)).toBeNull();
    expect(screen.getByRole('link', { name: 'example.org' })).toHaveAttribute(
      'rel',
      'noopener noreferrer nofollow ugc',
    );
  });

  it('says who edited the text instead of calling it AI-written', async () => {
    const answer = {
      state: 'finished',
      reportMarkdown: 'Anything at all',
      pagesRead: 0,
      sourcesFound: 0,
      sources: [],
      expiresAt: null,
      edited: true,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 })),
    );
    window.location.hash = TOKEN;
    renderView();

    expect(await screen.findByText(en.deepResearchShare.editedNote)).toBeInTheDocument();
    expect(en.deepResearchShare.editedNote).toContain('Edited by the person who shared it');
    expect(screen.queryByText(en.deepResearchShare.aiNote)).toBeNull();
  });

  it.each([
    ['a refused link', TOKEN],
    ['no token', ''],
  ])('shows one not-available state for %s', async (_case, hash) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 })),
    );
    window.location.hash = hash;
    renderView();

    await waitFor(() => {
      expect(screen.getByText(en.deepResearchShare.notFoundTitle)).toBeInTheDocument();
    });
  });
});

describe('what a shared page loads and sends', () => {
  it('loads no measurement tag', async () => {
    expect(await AnalyticsHead()).not.toBeNull();
    requestHeaders.set('x-claw-private-page', '1');
    expect(await AnalyticsHead()).toBeNull();
  });

  it('loads no measurement frame without JavaScript either', async () => {
    expect(await AnalyticsNoscript()).not.toBeNull();
    requestHeaders.set('x-claw-private-page', '1');
    expect(await AnalyticsNoscript()).toBeNull();
  });

  it('is never indexed, cached or named as a referrer', () => {
    const response = proxy(new NextRequest('https://claw.local/en/shares/deep-research'));

    expect(response.headers.get('x-robots-tag')).toContain('nosnippet');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('does not let a visitor switch another page to private', () => {
    const response = proxy(
      new NextRequest('https://claw.local/en/about', {
        headers: { 'x-claw-private-page': '1' },
      }),
    );

    expect(response.headers.get('x-middleware-request-x-claw-private-page')).toBeNull();
  });
});

describe('the share button', () => {
  const renderDialog = (): void => {
    render(
      <LocaleProvider initialLocale={Locale.EN} initialDictionary={en}>
        <QueryClientProvider client={new QueryClient()}>
          <DeepResearchShareDialog t={(key) => key} jobId="job-1" />
        </QueryClientProvider>
      </LocaleProvider>,
    );
  };

  it.each([
    [false, null, 0],
    [false, '2026-12-31T00:00:00.000Z', 1],
    [true, null, 1],
  ])(
    'with available=%s and a link made %s shows %s button',
    async (available, createdAt, count) => {
      const status = vi
        .spyOn(deepResearchShareRepository, 'status')
        .mockResolvedValue({ available, active: false, createdAt, expiresAt: null });
      renderDialog();

      await waitFor(() => expect(status).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 0));
      await waitFor(() => expect(screen.queryAllByRole('button')).toHaveLength(count));
      status.mockRestore();
    },
  );

  it('warns that the report shows the question', () => {
    expect(en.deepResearchShare.warning).toContain('shows your question');
  });
});

describe('saving an edit while a link is live', () => {
  it.each([
    [true, 1],
    [false, 0],
  ])('with a live link %s shows %s warning beside Save', async (active, count) => {
    const status = vi
      .spyOn(deepResearchShareRepository, 'status')
      .mockResolvedValue({ available: true, active, createdAt: null, expiresAt: null });
    vi.spyOn(deepResearchReportRepository, 'view').mockResolvedValue({
      revision: 0,
      markdown: 'Report',
      versions: [],
      translationEnabled: false,
    });
    render(
      <LocaleProvider initialLocale={Locale.EN} initialDictionary={en}>
        <QueryClientProvider client={new QueryClient()}>
          <DeepResearchReportPanel t={(key) => key} jobId="job-1" written="Report" isWritten />
        </QueryClientProvider>
      </LocaleProvider>,
    );
    await waitFor(() => expect(status).toHaveBeenCalled());
    fireEvent.click(screen.getByTestId('deep-report-edit'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    await waitFor(() =>
      expect(screen.queryAllByText('deepResearchShare.savePublishes')).toHaveLength(count),
    );
    vi.restoreAllMocks();
  });
});
