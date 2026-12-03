import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FileIngestionStatus } from '@/enums';
import { useDeleteFile } from '@/hooks/files/use-delete-file';
import { useFiles } from '@/hooks/files/use-files';
import type { UploadedFile } from '@/types';

import FilesPage from '../page';

vi.mock('@/lib/i18n', () => ({
  useTranslation: () => ({
    t: (key: string, params?: Record<string, string | number>) =>
      params === undefined ? key : `${key}|${JSON.stringify(params)}`,
    locale: 'en',
    dir: 'ltr',
  }),
}));
vi.mock('@/hooks/files/use-files', () => ({ useFiles: vi.fn() }));
vi.mock('@/hooks/files/use-delete-file', () => ({ useDeleteFile: vi.fn() }));
vi.mock('@/hooks/files/use-upload-file', () => ({
  useUploadFile: () => ({ uploadFile: vi.fn(), isPending: false, progressPercent: 0 }),
}));
vi.mock('@/components/files/file-upload-zone', () => ({ FileUploadZone: () => null }));
vi.mock('@/components/files/file-chunks-dialog', () => ({ FileChunksDialog: () => null }));
vi.mock('@/components/files/file-retention-badge', () => ({ FileRetentionBadge: () => null }));

const deleteFile = vi.fn();

function makeFile(overrides: Partial<UploadedFile>): UploadedFile {
  return {
    id: 'f1',
    userId: 'u1',
    filename: 'report.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
    storagePath: '',
    ingestionStatus: FileIngestionStatus.COMPLETED,
    createdAt: '2026-05-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
    ...overrides,
  };
}

function renderPage(files: UploadedFile[]): void {
  vi.mocked(useFiles).mockReturnValue({
    files,
    meta: undefined,
    isLoading: false,
    isError: false,
    error: null,
  } as unknown as ReturnType<typeof useFiles>);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <FilesPage />
    </QueryClientProvider>,
  );
}

const deleteButton = (): HTMLElement => screen.getByRole('button', { name: 'files.deleteFile' });

beforeEach(() => {
  deleteFile.mockReset();
  vi.mocked(useDeleteFile).mockReturnValue({
    deleteFile,
    isPending: false,
  } as unknown as ReturnType<typeof useDeleteFile>);
});

describe('deleting a file on the Files page', () => {
  it('asks first and deletes only after the confirmation', async () => {
    renderPage([makeFile({})]);

    await userEvent.click(deleteButton());

    expect(deleteFile).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('files.deleteConfirmTitle')).toBeInTheDocument();
    expect(
      within(dialog).getByText('files.deleteConfirmDesc|{"name":"report.pdf"}'),
    ).toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'files.deleteFile' }));

    expect(deleteFile).toHaveBeenCalledExactlyOnceWith('f1');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  // jsdom lays nothing out; the browser measure is a 222px overflow without this.
  it('wraps a long unbroken file name inside the dialog', async () => {
    renderPage([makeFile({ filename: `${'x'.repeat(90)}.txt` })]);

    await userEvent.click(deleteButton());

    expect(screen.getByText(/^files\.deleteConfirmDesc/)).toHaveClass('[overflow-wrap:anywhere]');
  });

  it.each([['common.cancel'], ['Escape']])(
    'deletes nothing on %s and returns focus to the delete button',
    async (way) => {
      renderPage([makeFile({})]);
      const opener = deleteButton();
      await userEvent.click(opener);

      if (way === 'Escape') {
        await userEvent.keyboard('{Escape}');
      } else {
        await userEvent.click(screen.getByRole('button', { name: way }));
      }

      expect(deleteFile).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).toBeNull();
      await waitFor(() => expect(opener).toHaveFocus());
    },
  );

  it.each([
    ['an expanded archive', { filename: 'a.zip', mimeType: 'application/zip', childCount: 3 }],
    ['an archive still being expanded', { filename: 'a.7z', mimeType: 'application/octet-stream' }],
  ])('says the extracted files go too for %s', async (_label, overrides) => {
    renderPage([makeFile(overrides)]);

    await userEvent.click(deleteButton());

    expect(
      screen.getByText(`files.deleteArchiveConfirmDesc|{"name":"${overrides.filename}"}`),
    ).toBeInTheDocument();
  });

  it('asks the same way from the phone row menu, and gives focus back to it', async () => {
    renderPage([makeFile({})]);
    const trigger = screen.getByRole('button', { name: 'files.fileFallback' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    screen.getByRole('menuitem', { name: 'files.deleteFile' }).focus();
    await userEvent.keyboard('{Enter}');

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(deleteFile).not.toHaveBeenCalled();
    await userEvent.keyboard('{Escape}');

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(document.body.style.pointerEvents).not.toBe('none');
  });
});
