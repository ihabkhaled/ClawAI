import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DeliveredFiles } from '@/components/chat/delivered-files';
import { MessageAttachments } from '@/components/chat/message-attachments';

const mocks = vi.hoisted(() => ({
  mimeType: '',
  filename: '',
  isArchive: false,
  save: vi.fn(),
}));

const translation = vi.hoisted(() => ({
  useTranslation: () => ({ t: (key: string): string => key, locale: 'en' }),
}));
vi.mock('@/lib/i18n', () => translation);
vi.mock('@/lib/i18n/use-translation', () => translation);
vi.mock('@/hooks/files/use-attachment-file-meta', () => ({
  useAttachmentFileMeta: () => ({
    file: { mimeType: mocks.mimeType, filename: mocks.filename, sizeBytes: 10 },
    isLoading: false,
    isError: false,
  }),
}));
vi.mock('@/hooks/files/use-archive-entries', () => ({
  useArchiveEntries: () => ({
    listing: mocks.isArchive
      ? {
          isArchive: true,
          archiveFileId: 'f1',
          filename: mocks.filename,
          entries: [],
          fileCount: 2,
          extractionError: null,
          ingestionStatus: 'COMPLETED',
        }
      : { isArchive: false },
    isLoading: false,
  }),
}));
vi.mock('@/utilities/file-download.utility', () => ({ saveBlobDownload: mocks.save }));

const show = (node: React.ReactElement): void => {
  render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);
};

describe('a file the chat hands back', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isArchive = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['x']))),
    );
  });

  it.each([
    ['a picture', 'image/png', 'photo.png'],
    ['a sound', 'audio/mpeg', 'song.mp3'],
    ['a video', 'video/mp4', 'clip.mp4'],
    ['an archive', 'application/zip', 'all.zip'],
    ['a document', 'application/pdf', 'report.pdf'],
    ['a sheet', 'application/vnd.ms-excel', 'table.xlsx'],
  ])('%s shows its name and one download button', (_name, mimeType, filename) => {
    Object.assign(mocks, { mimeType, filename, isArchive: filename.endsWith('.zip') });
    show(<DeliveredFiles files={[{ fileId: 'f1', filename }]} />);

    expect(screen.getAllByText(filename)).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: /attachment\.download/u })).toHaveLength(1);
    expect(screen.queryByText('chat.attachment.voiceNote')).toBeNull();
  });

  it('saves it under its own name', async () => {
    Object.assign(mocks, { mimeType: 'audio/mpeg', filename: 'song.mp3' });
    show(<DeliveredFiles files={[{ fileId: 'f1', filename: 'song.mp3' }]} />);
    fireEvent.click(screen.getByTestId('delivered-file-download'));

    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith(expect.anything(), 'song.mp3'));
  });

  it('says so when the file is gone', async () => {
    Object.assign(mocks, { mimeType: 'image/png', filename: 'photo.png' });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    );
    show(<DeliveredFiles files={[{ fileId: 'f1', filename: 'photo.png' }]} />);
    fireEvent.click(screen.getByTestId('delivered-file-download'));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'chat.fileCard.outputs.downloadsFailed',
    );
  });

  it('leaves the files the user attached as they were', () => {
    Object.assign(mocks, { mimeType: 'image/png', filename: 'photo.png' });
    show(<MessageAttachments fileIds={['f1']} />);

    expect(screen.queryByTestId('delivered-file-download')).toBeNull();
  });
});
