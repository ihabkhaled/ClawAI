import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FileLimitNotice } from '@/components/chat/file-limit-notice';
import { readFileLimit } from '@/utilities/file-limit.utility';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, number>) =>
      params ? `${key}:${String(params['used'])}/${String(params['limit'])}` : key,
  }),
}));

describe('FileLimitNotice (ADR-110)', () => {
  it('shows the translated limit with the numbers and a way to more files', () => {
    render(<FileLimitNotice used={15} limit={15} />);
    expect(screen.getByText('chat.fileLimitTitle')).toBeInTheDocument();
    expect(screen.getByText('chat.fileLimitBody:15/15')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'chat.limits.upgradeCta' })).toHaveAttribute(
      'href',
      '/plan',
    );
  });

  it('names file tasks, not AI-written files, for file work done without an AI', () => {
    render(<FileLimitNotice used={3} limit={3} isFileTask />);
    expect(screen.getByText('chat.fileTaskLimitTitle')).toBeInTheDocument();
    expect(screen.getByText('chat.fileTaskLimitBody:3/3')).toBeInTheDocument();
    expect(screen.queryByText('chat.fileLimitTitle')).not.toBeInTheDocument();
  });

  it('says that too many jobs failed, not that the files of the day are used up', () => {
    render(<FileLimitNotice used={30} limit={30} tooManyFailures />);
    expect(screen.getByTestId('file-limit-notice')).toHaveTextContent(
      'chat.fileCard.reasons.tooManyFailures',
    );
    expect(screen.queryByText('chat.fileLimitTitle')).not.toBeInTheDocument();
    // A higher plan does not change it.
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('readFileLimit', () => {
  it.each([
    [
      { type: 'file_limit', fileLimit: { used: 15, limit: 15, window: 'DAY' } },
      { used: 15, limit: 15 },
    ],
    [
      { type: 'file_limit', fileLimit: { used: 30, limit: 30, window: 'HOUR' } },
      { used: 30, limit: 30, tooManyFailures: true },
    ],
    [
      {
        type: 'file_limit',
        fileLimit: { used: 3, limit: 3, window: 'DAY', feature: 'FILE_TRANSFORM' },
      },
      { used: 3, limit: 3, isFileTask: true },
    ],
    [
      {
        type: 'file_limit',
        fileLimit: { used: 30, limit: 30, window: 'HOUR', feature: 'FILE_TRANSFORM' },
      },
      { used: 30, limit: 30, tooManyFailures: true },
    ],
    [{ type: 'file_generation', generationId: 'g1' }, null],
    [{ type: 'file_limit', fileLimit: { used: '15', limit: 15 } }, null],
    [{ type: 'file_limit' }, null],
    [null, null],
  ])('%j → %j', (metadata, expected) => {
    expect(readFileLimit(metadata)).toEqual(expected);
  });
});
