import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DownloadJobRow } from '@/components/local-frontier/download-job-row';
import { CatalogCategoryFilter } from '@/components/models/catalog-category-filter';
import { DownloadProgressBar } from '@/components/models/download-progress-bar';
import { Locale } from '@/enums/locale.enum';
import { getTranslation } from '@/lib/i18n/translations';
import type { DownloadProgressBarProps } from '@/types';
import type { DownloadJobRowProps } from '@/types/local-frontier-ui.types';
import {
  formatDuration,
  formatMilliseconds,
  formatSpeed,
} from '@/utilities/format-duration.utility';

const t = (key: string, params?: Record<string, string | number>): string =>
  getTranslation(Locale.AR, key, params);

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      getTranslation(Locale.AR, key, params),
    locale: Locale.AR,
  }),
}));

describe('durations and speeds use the reader units', () => {
  it('keeps the English shape and translates the units', () => {
    expect(formatDuration(65_000, Locale.EN)).toBe('1m 5s');
    expect(formatDuration(5_000, Locale.EN)).toBe('5s');
    expect(formatDuration(3_900_000, Locale.EN)).toBe('1h 5m');
    expect(formatDuration(65_000, Locale.AR)).not.toMatch(/[a-z]/iu);
    expect(formatSpeed(1_572_864, Locale.EN)).toBe('1.5 MB/s');
    expect(formatSpeed(0, Locale.AR)).not.toContain('MB/s');
    expect(formatSpeed(524_288, Locale.AR)).not.toContain('KB/s');
    expect(formatMilliseconds(250, Locale.EN)).toBe('250 ms');
    expect(formatMilliseconds(250, Locale.AR)).not.toContain('ms');
  });

  it('survives hostile numbers and an unknown locale', () => {
    expect(formatDuration(-5_000, Locale.EN)).toBe('0s');
    expect(formatDuration(Number.NaN, Locale.EN)).toBe('0s');
    expect(formatSpeed(Number.POSITIVE_INFINITY, Locale.EN)).toBe('0 MB/s');
    expect(() => formatDuration(1_000, 'not a locale')).not.toThrow();
  });
});

describe('download words', () => {
  it('translates the status of a catalog download', () => {
    const job = {
      id: 'job-1',
      modelName: 'model',
      status: 'IN_PROGRESS',
      progress: 40,
      downloadedBytes: null,
      totalBytes: null,
    } as unknown as DownloadProgressBarProps['job'];

    const { container } = render(
      <DownloadProgressBar
        job={job}
        stats={undefined}
        onCancel={() => undefined}
        isCancelPending={false}
        t={t}
      />,
    );

    expect(screen.getByText(t('codeLabels.pullStatus.IN_PROGRESS'))).toBeInTheDocument();
    expect(container.textContent).not.toContain('Downloading');
  });

  it('translates the categories', () => {
    const { container } = render(
      <CatalogCategoryFilter selectedCategory={undefined} onSelect={() => undefined} t={t} />,
    );

    expect(container.textContent).not.toMatch(/Coding|General|Reasoning|Routing|Generation/u);
    expect(screen.getByText(t('codeLabels.modelCategoryGeneral'))).toBeInTheDocument();
  });

  it('translates the status badge of a frontier download', () => {
    const view = {
      job: {
        id: 'job-1',
        modelId: 'model-1234',
        status: 'FAILED',
        phase: null,
        downloadedBytes: '0',
        totalBytes: '0',
        completedFiles: 0,
        totalFiles: 1,
        retryAttempts: 0,
        startedAt: null,
        currentFile: null,
        installStep: null,
        errorMessage: null,
        resumedAt: null,
      },
      progress: undefined,
      entry: undefined,
    } as unknown as DownloadJobRowProps['view'];

    render(
      <DownloadJobRow
        view={view}
        onCancel={() => undefined}
        onRetry={() => undefined}
        labels={{} as DownloadJobRowProps['labels']}
      />,
    );

    expect(screen.queryByText('FAILED')).toBeNull();
    expect(screen.getByText(t('codeLabels.pullStatus.FAILED'))).toBeInTheDocument();
  });
});
