import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DownloadProgressBar } from '@/components/models/download-progress-bar';
import type { DownloadProgressBarProps } from '@/types';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ locale: 'en' }) }));

const t = (key: string, params?: Record<string, string | number>): string =>
  params === undefined ? key : `${key}:${String(params['duration'])}`;

const job = {
  id: 'job-1',
  modelName: 'model',
  status: 'IN_PROGRESS',
  progress: 40,
  downloadedBytes: null,
  totalBytes: null,
} as unknown as DownloadProgressBarProps['job'];

const stats = {
  speedBytesPerSec: 0,
  elapsedMs: 65_000,
  estimatedRemainingMs: 5_000,
} as unknown as DownloadProgressBarProps['stats'];

const draw = (overrides: Partial<DownloadProgressBarProps['job']>): void => {
  render(
    <DownloadProgressBar
      job={{ ...job, ...overrides }}
      stats={stats}
      onCancel={() => undefined}
      isCancelPending={false}
      t={t}
    />,
  );
};

describe('DownloadProgressBar words', () => {
  it('translates elapsed and remaining time while downloading', () => {
    draw({});

    expect(screen.getByText('catalog.elapsed:1m 5s')).toBeInTheDocument();
    expect(screen.getByText('catalog.timeLeft:5s')).toBeInTheDocument();
  });

  it('translates elapsed time while installing', () => {
    draw({ status: 'INSTALLING' as DownloadProgressBarProps['job']['status'] });

    expect(screen.getByText('catalog.elapsed:1m 5s')).toBeInTheDocument();
  });
});
