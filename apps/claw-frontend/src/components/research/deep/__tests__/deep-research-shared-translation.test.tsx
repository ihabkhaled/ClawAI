import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepResearchSharedReportBody } from '@/components/research/deep/deep-research-shared-report-body';
import { DeepReportTranslationStatus } from '@/enums/deep-research-report.enum';
import { DeepShareState } from '@/enums/deep-share-state.enum';
import { Locale } from '@/enums/locale.enum';
import { LocaleProvider, useTranslation } from '@/lib/i18n';
import { en } from '@/lib/i18n/locales/en';
import { deepResearchShareRepository } from '@/repositories/research/deep-research-share.repository';
import { ApiClientError } from '@/services/shared/api-client';
import { useAuthStore } from '@/stores/auth.store';
import type { DeepSharePublicView } from '@/types/deep-research-share.types';

vi.mock('@/repositories/research/deep-research-share.repository', () => ({
  deepResearchShareRepository: { translate: vi.fn(), translation: vi.fn() },
}));

const repository = vi.mocked(deepResearchShareRepository);
const TOKEN = 't'.repeat(43);
const VIEW: DeepSharePublicView = {
  state: DeepShareState.FINISHED,
  reportMarkdown: 'The written report.',
  pagesRead: 1,
  sourcesFound: 1,
  sources: [],
  expiresAt: null,
  edited: false,
  revision: 0,
  translationEnabled: true,
};

function Body({ view }: { view: DeepSharePublicView }): React.ReactElement {
  const { t } = useTranslation();
  return <DeepResearchSharedReportBody t={t} token={TOKEN} view={view} />;
}

const show = (view: DeepSharePublicView = VIEW): void => {
  render(
    <LocaleProvider initialLocale={Locale.EN} initialDictionary={en}>
      <QueryClientProvider
        client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
      >
        <Body view={view} />
      </QueryClientProvider>
    </LocaleProvider>,
  );
};

const choose = (value: string): void => {
  fireEvent.change(screen.getByTestId('deep-shared-language'), { target: { value } });
};

describe('a shared report in another language', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    useAuthStore.setState({ isAuthenticated: true });
  });

  it('shows a report longer than one chat message whole', () => {
    show({ ...VIEW, reportMarkdown: `${'A long finding. '.repeat(4_000)}\n\nThe last word.` });
    expect(screen.getByText('The last word.')).toBeInTheDocument();
    expect(screen.queryByText(en.deepResearchShare.truncated)).toBeNull();
  });

  it('asks nothing of the server for a signed-out reader, and offers sign-in', () => {
    useAuthStore.setState({ isAuthenticated: false });
    show();
    expect(screen.queryByTestId('deep-shared-language')).toBeNull();
    expect(
      screen.getByRole('link', { name: en.deepResearchShare.signInToTranslate }),
    ).toHaveAttribute('href', '/login');
    expect(repository.translate).not.toHaveBeenCalled();
    expect(repository.translation).not.toHaveBeenCalled();
  });

  it('shows the translation and goes back to the original', async () => {
    const ready = {
      locale: Locale.DE,
      revision: 0,
      status: DeepReportTranslationStatus.READY,
      markdown: 'Der Bericht.',
    };
    repository.translate.mockResolvedValue(ready);
    repository.translation.mockResolvedValue(ready);
    show();
    choose(Locale.DE);
    expect(await screen.findByText('Der Bericht.')).toBeInTheDocument();
    expect(repository.translate).toHaveBeenCalledTimes(1);
    expect(repository.translate).toHaveBeenCalledWith(TOKEN, Locale.DE);
    fireEvent.click(screen.getByRole('button', { name: en.threadTranslation.showOriginal }));
    expect(await screen.findByText('The written report.')).toBeInTheDocument();
  });

  it('says the day is used up and keeps the original', async () => {
    repository.translate.mockRejectedValue(new ApiClientError({ message: 'limit', status: 429 }));
    repository.translation.mockResolvedValue({
      locale: Locale.FR,
      revision: 0,
      status: DeepReportTranslationStatus.NONE,
      markdown: null,
    });
    show();
    choose(Locale.FR);
    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(en.deepResearchShare.translateLimit),
    );
    expect(screen.getByText('The written report.')).toBeInTheDocument();
  });

  it.each([
    ['switched off', { ...VIEW, translationEnabled: false }],
    ['not finished', { ...VIEW, state: DeepShareState.WRITING }],
  ])('offers nothing while %s', (_name, view) => {
    show(view);
    expect(screen.queryByTestId('deep-shared-language')).toBeNull();
    expect(screen.queryByRole('link', { name: en.deepResearchShare.signInToTranslate })).toBeNull();
  });
});
