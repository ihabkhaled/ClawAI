import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeepReportTranslationStatus } from '@/enums/deep-research-report.enum';
import { Locale } from '@/enums/locale.enum';
import { useDeepReport } from '@/hooks/research/use-deep-report';
import { deepResearchReportRepository } from '@/repositories/research/deep-research-report.repository';

vi.mock('@/repositories/research/deep-research-report.repository', () => ({
  deepResearchReportRepository: {
    view: vi.fn(),
    version: vi.fn(),
    save: vi.fn(),
    translation: vi.fn(),
    translate: vi.fn(),
  },
}));

const repository = vi.mocked(deepResearchReportRepository);
const VIEW = { revision: 0, markdown: 'written', versions: [], translationEnabled: true };

function start(): { current: ReturnType<typeof useDeepReport> } {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }): React.ReactElement => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useDeepReport('job-1', 'written'), { wrapper }).result;
}

describe('useDeepReport', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    repository.view.mockResolvedValue(VIEW);
  });

  it('shows and exports the translation once it is ready', async () => {
    const ready = {
      locale: Locale.DE,
      revision: 0,
      status: DeepReportTranslationStatus.READY,
      markdown: 'übersetzt',
    };
    repository.translate.mockResolvedValue(ready);
    repository.translation.mockResolvedValue(ready);
    const result = start();
    await waitFor(() => expect(result.current.canTranslate).toBe(true));
    act(() => result.current.chooseLocale(Locale.DE));
    await waitFor(() => expect(result.current.content).toBe('übersetzt'));
  });

  it('keeps the original and says so when a translation cannot be made', async () => {
    repository.translate.mockRejectedValue(new Error('off'));
    repository.translation.mockResolvedValue({
      locale: Locale.DE,
      revision: 0,
      status: DeepReportTranslationStatus.NONE,
      markdown: null,
    });
    const result = start();
    await waitFor(() => expect(result.current.canTranslate).toBe(true));
    act(() => result.current.chooseLocale(Locale.DE));
    await waitFor(() =>
      expect(result.current.errorKey).toBe('deepResearchJobs.report.translateFailed'),
    );
    expect(result.current.content).toBe('written');
  });

  it('keeps the draft when a save is refused', async () => {
    repository.save.mockRejectedValue(new Error('conflict'));
    const result = start();
    await waitFor(() => expect(result.current.canTranslate).toBe(true));
    act(() => result.current.startEdit());
    act(() => result.current.changeDraft('mine'));
    act(() => result.current.save());
    await waitFor(() => expect(result.current.errorKey).toBe('deepResearchJobs.report.saveFailed'));
    expect(result.current.draft).toBe('mine');
    expect(repository.save).toHaveBeenCalledWith('job-1', 'mine', 0);
  });
});
