import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MessageAttachmentItem } from '@/components/chat/message-attachment-item';
import { FileIngestionStatus } from '@/enums';
import type { UploadedFile } from '@/types';

// Bug (live, 2026-09-24): every attachment under a sent message — image,
// voice note, video note, PDF, docx, zip, everything — rendered the exact
// same generic broken-image placeholder ("Attached file" + the browser's
// broken-<img> glyph), because MessageAttachmentItem force-fed every
// non-archive attachment through an <img> tag regardless of its real
// mimeType. This suite proves each category now routes to the component that
// can actually render it, and that the old universal placeholder never shows
// for a resolved, known type.
const mockUseMessageAttachmentItem = vi.fn();
const mockUseAttachmentFileMeta = vi.fn();

vi.mock('@/hooks/chat/use-message-attachment-item', () => ({
  useMessageAttachmentItem: (...args: unknown[]) => mockUseMessageAttachmentItem(...args),
}));
vi.mock('@/hooks/files/use-attachment-file-meta', () => ({
  useAttachmentFileMeta: (...args: unknown[]) => mockUseAttachmentFileMeta(...args),
}));
vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({ t: (key: string) => key, locale: 'en', dir: 'ltr' }),
}));
let mockBlobError: Error | null = null;
const mockThumbnailBlob = vi.fn();
vi.mock('@/hooks/files/use-file-thumbnail-blob', () => ({
  useFileThumbnailBlob: (...args: unknown[]) => {
    mockThumbnailBlob(...args);
    return { blobUrl: null, isError: mockBlobError !== null };
  },
}));
vi.mock('@/hooks/chat/use-authenticated-file-blob', () => ({
  useAuthenticatedFileBlob: () => ({
    blobUrl: null,
    blob: null,
    isLoading: false,
    error: mockBlobError,
    load: vi.fn(),
  }),
}));

function notResolvingAsArchive(): void {
  mockUseMessageAttachmentItem.mockReturnValue({
    t: (key: string) => key,
    listing: undefined,
    isResolving: false,
    rejection: null,
    isExpanded: false,
    toggleExpanded: vi.fn(),
    passwordPrompt: {},
  });
}

function metaFile(overrides: Partial<UploadedFile>): UploadedFile {
  return {
    id: 'file-1',
    userId: 'u1',
    filename: 'file',
    mimeType: 'application/octet-stream',
    sizeBytes: 100,
    storagePath: '/x',
    ingestionStatus: FileIngestionStatus.COMPLETED,
    createdAt: '2026-09-24T00:00:00Z',
    updatedAt: '2026-09-24T00:00:00Z',
    ...overrides,
  };
}

describe('MessageAttachmentItem', () => {
  beforeEach(() => {
    mockBlobError = null;
    mockThumbnailBlob.mockClear();
  });

  it('shows a placeholder while metadata is still resolving', () => {
    mockUseMessageAttachmentItem.mockReturnValue({
      t: (key: string) => key,
      listing: undefined,
      isResolving: true,
      rejection: null,
      isExpanded: false,
      toggleExpanded: vi.fn(),
      passwordPrompt: {},
    });
    mockUseAttachmentFileMeta.mockReturnValue({ file: undefined, isLoading: true, isError: false });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.queryByTestId('attachment-media-preview')).not.toBeInTheDocument();
    expect(screen.queryByTestId('attachment-file-preview')).not.toBeInTheDocument();
  });

  it('routes an image to the thumbnail, not the file/media preview', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'image/png', filename: 'photo.png' }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.queryByTestId('attachment-media-preview')).not.toBeInTheDocument();
    expect(screen.queryByTestId('attachment-file-preview')).not.toBeInTheDocument();
  });

  it('routes a voice note to the media preview with a Play control, not the old broken placeholder', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'audio/mpeg', filename: 'note.mp3' }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('attachment-media-preview')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'chat.attachment.play chat.attachment.voiceNote' }),
    ).toBeInTheDocument();
  });

  it('routes a video note to the media preview with a Play control', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'video/mp4', filename: 'clip.mp4' }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('attachment-media-preview')).toBeInTheDocument();
  });

  it('routes a PDF to the file preview with a View action (native viewer)', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'application/pdf', filename: 'report.pdf' }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('attachment-file-preview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /chat\.attachment\.view/ })).toBeInTheDocument();
    expect(screen.getByText('report.pdf')).toBeInTheDocument();
  });

  it('routes a plaintext file to the file preview (readable-preview branch)', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'text/plain', filename: 'notes.txt' }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('attachment-file-preview')).toBeInTheDocument();
  });

  it('routes a docx (no in-app viewer) to the file preview with only Download, no broken View', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        filename: 'plan.docx',
      }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('attachment-file-preview')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /chat\.attachment\.download/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /chat\.attachment\.view/ }),
    ).not.toBeInTheDocument();
  });

  it('an archive still renders the archive card, unaffected by the new routing', () => {
    mockUseMessageAttachmentItem.mockReturnValue({
      t: (key: string) => key,
      listing: {
        archiveFileId: 'file-1',
        filename: 'bundle.zip',
        ingestionStatus: FileIngestionStatus.COMPLETED,
        extractionError: null,
        isArchive: true,
        entries: [],
        unlistedEntryCount: 0,
      },
      isResolving: false,
      rejection: null,
      isExpanded: false,
      toggleExpanded: vi.fn(),
      passwordPrompt: {},
    });
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'application/zip', filename: 'bundle.zip' }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('archive-attachment-card')).toBeInTheDocument();
    expect(screen.queryByTestId('attachment-file-preview')).not.toBeInTheDocument();
  });

  // 2026-11-29: a tile must never pull megabytes just to be drawn.
  it('shows a large image as a file card that downloads only on request', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'image/png', filename: 'scan.png', sizeBytes: 40 * 1024 * 1024 }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('attachment-file-preview')).toBeInTheDocument();
    expect(mockThumbnailBlob).not.toHaveBeenCalled();
  });

  it('downloads nothing when the metadata failed to resolve (it could be a 50 MB video)', () => {
    notResolvingAsArchive();
    mockUseAttachmentFileMeta.mockReturnValue({ file: undefined, isLoading: false, isError: true });

    render(<MessageAttachmentItem fileId="file-1" />);

    expect(screen.getByTestId('attachment-file-preview')).toHaveTextContent('chat.attachedFile');
    expect(mockThumbnailBlob).not.toHaveBeenCalled();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  // Production (claw-ai.co, 2026-09-24): an image past retention answered the
  // metadata call with 404 and the download with 404 — the bubble showed the
  // browser's broken-image glyph. It must be a named, translated file card.
  it('shows an unavailable file card when an image attachment can no longer be downloaded', () => {
    notResolvingAsArchive();
    mockBlobError = new Error('Attachment download failed (404)');
    mockUseAttachmentFileMeta.mockReturnValue({
      file: metaFile({ mimeType: 'image/jpeg', filename: 'receipt.jpg' }),
      isLoading: false,
      isError: false,
    });

    render(<MessageAttachmentItem fileId="file-1" />);

    const card = screen.getByTestId('attachment-unavailable');
    expect(card).toHaveTextContent('receipt.jpg');
    expect(card).toHaveTextContent('chat.attachment.unavailable');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});
