import { ArchiveResultCode } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ArchiveResultNotice } from '@/components/chat/archive-result-notice';
import type { ArchiveResultData } from '@/types/archive-result.types';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params === undefined ? key : `${key} ${JSON.stringify(params)}`,
  }),
}));
vi.mock('@/components/chat/message-attachments', () => ({
  MessageAttachments: ({ fileIds }: { fileIds: string[] }) => (
    <div data-testid="files">{fileIds.join(',')}</div>
  ),
}));

const RESULT: ArchiveResultData = {
  code: ArchiveResultCode.DELIVERED,
  reasonCode: null,
  sourceName: 'a.7z',
  outputName: 'a-protected.zip',
  encrypted: true,
  weakEncryption: false,
  fileCount: 3,
  skippedCount: 1,
  skippedPaths: ['bad.exe'],
  fileIds: ['out-1'],
};

describe('ArchiveResultNotice', () => {
  it('names the delivered file, what was left out, and offers the download', () => {
    render(<ArchiveResultNotice result={RESULT} />);

    expect(screen.getByText(/archive\.results\.DELIVERED/u).textContent).toContain(
      'a-protected.zip',
    );
    expect(screen.getByText('archive.encryptedNote')).toBeDefined();
    expect(screen.getByText('bad.exe')).toBeDefined();
    expect(screen.getByTestId('files').textContent).toBe('out-1');
  });

  it('warns that ZipCrypto is weak instead of naming AES', () => {
    render(<ArchiveResultNotice result={{ ...RESULT, weakEncryption: true }} />);

    expect(screen.getByText('archive.weakEncryptionNote')).toBeDefined();
    expect(screen.queryByText('archive.encryptedNote')).toBeNull();
  });

  it('shows only the reason when no file was made', () => {
    render(
      <ArchiveResultNotice
        result={{
          ...RESULT,
          code: ArchiveResultCode.REFUSED,
          reasonCode: 'ZIP_BOMB_RATIO',
          encrypted: false,
          skippedCount: 0,
          fileIds: [],
        }}
      />,
    );

    expect(screen.getByText(/archive\.reasonNote/u).textContent).toContain('ZIP_BOMB_RATIO');
    expect(screen.queryByText('archive.encryptedNote')).toBeNull();
    expect(screen.getByTestId('files').textContent).toBe('');
  });
});
