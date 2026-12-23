import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FileDeleteCard } from '@/components/chat/file-delete-card';
import { FileSendCard } from '@/components/chat/file-send-card';
import { FileTransformNotice } from '@/components/chat/file-transform-notice';
import { FileDeleteStatus } from '@/enums/file-delete-status.enum';
import { FileSendChannel } from '@/enums/file-send-channel.enum';
import type { Locale } from '@/enums/locale.enum';
import { ApiClientError } from '@/services/shared/api-client';
import type { FileDeleteRequestView, FileTransformView } from '@/types/file-studio.types';

const mocks = vi.hoisted(() => ({
  locale: 'en',
  get: vi.fn(),
  post: vi.fn(),
  delete: vi.fn(),
  downloadBlob: vi.fn(),
  getFile: vi.fn(),
  save: vi.fn(),
}));

vi.mock('@/lib/i18n', async () => {
  const { getDictionary } = await import('@/lib/i18n/translations');
  const { resolveTranslation } = await import('@/lib/i18n/translation-resolver');
  return {
    useTranslation: () => ({
      t: (key: string, params?: Record<string, string | number>) =>
        resolveTranslation(getDictionary(mocks.locale as Locale), key, params),
      locale: mocks.locale,
    }),
  };
});
vi.mock('@/services/shared/api-client', async (original) => ({
  ...(await original<object>()),
  apiClient: { get: mocks.get, post: mocks.post, delete: mocks.delete },
}));
vi.mock('@/repositories/files/files.repository', () => ({
  filesRepository: { downloadBlob: mocks.downloadBlob, getFile: mocks.getFile },
}));
vi.mock('@/utilities/file-download.utility', () => ({ saveBlobDownload: mocks.save }));
vi.mock('@/components/chat/message-attachments', () => ({
  MessageAttachments: ({ fileIds }: { fileIds: string[] }) => (
    <div data-testid="files">{fileIds.join(',')}</div>
  ),
}));

const show = (node: React.ReactElement): ReturnType<typeof render> =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({
          defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
        })
      }
    >
      {node}
    </QueryClientProvider>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  mocks.locale = 'en';
});

const VIEW: FileTransformView = {
  files: [
    { fileId: 'f1', filename: 'a.pdf' },
    { fileId: 'f2', filename: 'b.pdf' },
    { fileId: 'f3', filename: null },
  ],
  failures: [{ label: 'WEBM', errorCode: 'PLAN_LIMIT', errorParams: { used: 5, limit: 5 } }],
  missed: [{ label: '<b>bad</b>.docx', errorCode: 'SOURCE_CORRUPT', errorParams: null }],
  lossNotes: ['layout'],
  infos: [{ notes: ['text_only'] }, { notes: ['text_only'] }],
};

describe('FileTransformNotice', () => {
  it('shows what was made, what was not and why, and each note once', () => {
    show(<FileTransformNotice view={VIEW} messageId="m1" />);

    expect(screen.getByTestId('files').textContent).toBe('f1,f2,f3');
    expect(screen.getByRole('alert').textContent).toContain('(5 of 5)');
    // A file name is text, never markup.
    expect(screen.getByText('<b>bad</b>.docx')).toBeDefined();
    expect(screen.getByTestId('file-loss-notes')).toBeDefined();
    expect(screen.getAllByText(/Only the text was compared/u)).toHaveLength(1);
  });

  it('names every file that is missing, also two with the same name', () => {
    const missed = [VIEW.missed, VIEW.missed].flat();
    const warned = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show(<FileTransformNotice view={{ ...VIEW, missed }} messageId="m1" />);

    expect(screen.getAllByText('<b>bad</b>.docx')).toHaveLength(2);
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
  });

  it('offers "download all" only for several files', () => {
    show(<FileTransformNotice view={{ ...VIEW, files: VIEW.files.slice(0, 1) }} messageId="m1" />);
    expect(screen.queryByTestId('download-all')).toBeNull();
  });

  it('saves every file in turn, looks up a missing name, and names the one that failed', async () => {
    mocks.getFile.mockResolvedValue({ filename: 'c.pdf' });
    mocks.downloadBlob.mockImplementation((id: string) =>
      id === 'f2' ? Promise.reject(new Error('gone')) : Promise.resolve(new Blob([id])),
    );
    show(<FileTransformNotice view={VIEW} messageId="m1" />);

    fireEvent.click(screen.getByTestId('download-all'));

    await waitFor(() => expect(screen.queryByTestId('download-all-stop')).toBeNull(), {
      timeout: 4000,
    });
    expect(mocks.save.mock.calls.map(([, name]) => String(name))).toEqual(['a.pdf', 'c.pdf']);
    expect(screen.getByText(/Could not download: b\.pdf/u)).toBeDefined();
    // The list is ready to be downloaded again.
    expect(screen.getByTestId('download-all')).toHaveProperty('disabled', false);
  });

  it('stops after the file in hand', async () => {
    let finish: (blob: Blob) => void = () => undefined;
    mocks.downloadBlob.mockReturnValue(
      new Promise<Blob>((resolve) => {
        finish = resolve;
      }),
    );
    show(<FileTransformNotice view={VIEW} messageId="m1" />);
    fireEvent.click(screen.getByTestId('download-all'));
    fireEvent.click(screen.getByTestId('download-all-stop'));
    act(() => finish(new Blob(['x'])));

    await waitFor(() => expect(screen.queryByTestId('download-all-stop')).toBeNull(), {
      timeout: 4000,
    });
    expect(mocks.downloadBlob).toHaveBeenCalledTimes(1);
  });
});

describe('FileDeleteCard', () => {
  const request = {
    status: FileDeleteStatus.NEEDS_CONFIRM,
    items: [
      { fileId: 'f1', filename: 'old.zip', sizeBytes: 2048, extractedFiles: 7 },
      { fileId: 'f2', filename: 'b.pdf', sizeBytes: 10, extractedFiles: 0 },
    ],
    deleted: [],
    failed: [],
  };

  it('lists the files and deletes only on the click', async () => {
    mocks.post.mockResolvedValue({ data: undefined });
    show(<FileDeleteCard request={request} messageId="m1" threadId="t1" />);

    expect(screen.getByText('old.zip')).toBeDefined();
    expect(screen.getByText(/7/u).textContent).toContain('extracted');
    expect(mocks.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('file-delete-confirm'));
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith('/chat-messages/m1/file-delete', { confirm: true }),
    );
  });

  it('keeps the files when the user says so', async () => {
    mocks.post.mockResolvedValue({ data: undefined });
    show(<FileDeleteCard request={request} messageId="m1" threadId="t1" />);
    fireEvent.click(screen.getByTestId('file-delete-keep'));
    await waitFor(() =>
      expect(mocks.post).toHaveBeenCalledWith('/chat-messages/m1/file-delete', { confirm: false }),
    );
  });

  it('says when it could not delete, and shows no button once answered', async () => {
    mocks.post.mockRejectedValue(new Error('down'));
    const { unmount } = show(<FileDeleteCard request={request} messageId="m1" threadId="t1" />);
    fireEvent.click(screen.getByTestId('file-delete-confirm'));
    expect((await screen.findByRole('alert')).textContent).toContain('could not be deleted');
    unmount();

    show(
      <FileDeleteCard
        request={{ ...request, status: FileDeleteStatus.DELETED, deleted: ['old.zip'] }}
        messageId="m1"
        threadId="t1"
      />,
    );
    expect(screen.getByTestId('file-delete-outcome').textContent).toBe('Deleted: old.zip.');
    expect(screen.queryByTestId('file-delete-confirm')).toBeNull();
  });
});

describe('FileDeleteCard focus', () => {
  const request = {
    status: FileDeleteStatus.NEEDS_CONFIRM,
    items: [{ fileId: 'f1', filename: 'a.pdf', sizeBytes: 10, extractedFiles: 0 }],
    deleted: [],
    failed: [],
  };
  const done = { ...request, status: FileDeleteStatus.DELETED, deleted: ['a.pdf'] };
  const card = (value: FileDeleteRequestView): React.ReactElement => (
    <FileDeleteCard request={value} messageId="m1" threadId="t1" />
  );

  it('moves to the result of the click, and never when an old chat is opened', async () => {
    mocks.post.mockResolvedValue({ data: undefined });
    const client = new QueryClient();
    const wrap = (value: FileDeleteRequestView): React.ReactElement => (
      <QueryClientProvider client={client}>{card(value)}</QueryClientProvider>
    );
    const view = render(wrap(request));
    fireEvent.click(screen.getByTestId('file-delete-confirm'));
    await waitFor(() =>
      expect(screen.getByTestId('file-delete-confirm')).toHaveProperty('disabled', false),
    );
    view.rerender(wrap(done));
    expect(screen.getByTestId('file-delete-outcome')).toBe(document.activeElement);
    view.unmount();

    show(card(done));
    expect(screen.getByTestId('file-delete-outcome')).not.toBe(document.activeElement);
  });
});

describe('FileSendCard', () => {
  const request = { fileId: 'f1', channel: FileSendChannel.EMAIL };
  const preview = {
    deliveryId: 'd1',
    channel: FileSendChannel.EMAIL,
    filename: 'a.pdf',
    sizeBytes: 2048,
    destination: 'me@example.com',
    expiresInSeconds: 600,
  };

  it.each([
    [true, 1],
    [false, 0],
  ])('says before sending that platform media is for own use: %s', async (platformMedia, count) => {
    mocks.post.mockResolvedValueOnce({ data: { ...preview, platformMedia } });
    show(<FileSendCard request={request} />);
    fireEvent.click(screen.getByTestId('file-send-next'));
    await screen.findByTestId('file-send-preview');
    expect(screen.queryAllByTestId('file-send-platform-note')).toHaveLength(count);
  });

  it('does nothing until the click, shows the address, and sends on the second click', async () => {
    mocks.locale = 'ar';
    mocks.post.mockResolvedValueOnce({ data: preview }).mockResolvedValueOnce({
      data: { ...preview, delivered: true, url: null },
    });
    show(<FileSendCard request={request} />);
    expect(mocks.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('file-send-next'));
    expect((await screen.findByTestId('file-send-preview')).textContent).toContain(
      'me@example.com',
    );
    expect(mocks.post).toHaveBeenCalledExactlyOnceWith('/workspace/deliveries', {
      ...request,
      language: 'ar',
    });

    fireEvent.click(screen.getByTestId('file-send-next'));
    expect((await screen.findByTestId('file-send-done')).textContent).toContain('me@example.com');
    expect(mocks.post).toHaveBeenLastCalledWith('/workspace/deliveries/d1/confirm', {
      confirm: true,
    });
  });

  it('names the file before the first click, and asks the server without that name', async () => {
    mocks.post.mockResolvedValueOnce({ data: preview });
    show(<FileSendCard request={{ ...request, filename: 'a.pdf' }} />);
    expect(screen.getByText('a.pdf')).toBeDefined();

    fireEvent.click(screen.getByTestId('file-send-next'));
    await screen.findByTestId('file-send-preview');
    expect(mocks.post).toHaveBeenCalledWith('/workspace/deliveries', {
      ...request,
      language: 'en',
    });
    expect(screen.getAllByText('a.pdf')).toHaveLength(1);
  });

  it('gives the result the focus its button had', async () => {
    mocks.post
      .mockResolvedValueOnce({ data: preview })
      .mockResolvedValueOnce({ data: { ...preview, delivered: true, url: null } });
    show(<FileSendCard request={request} />);
    fireEvent.click(screen.getByTestId('file-send-next'));
    await screen.findByTestId('file-send-preview');
    fireEvent.click(screen.getByTestId('file-send-next'));

    expect(await screen.findByTestId('file-send-done')).toBe(document.activeElement);
  });

  it('gives the reason of a refusal', async () => {
    mocks.post.mockRejectedValue(
      new ApiClientError({ message: 'x', status: 409, code: 'DELIVERY_DRIVE_NOT_CONNECTED' }),
    );
    show(<FileSendCard request={{ ...request, channel: FileSendChannel.DRIVE }} />);
    fireEvent.click(screen.getByTestId('file-send-next'));
    expect((await screen.findByRole('alert')).textContent).toContain('Connect your Google Drive');
  });

  it('warns that it may have been sent when the answer was lost, and asks again from the start', async () => {
    mocks.post
      .mockResolvedValueOnce({ data: preview })
      .mockRejectedValueOnce(new ApiClientError({ message: 'x', status: 504 }));
    show(<FileSendCard request={request} />);
    fireEvent.click(screen.getByTestId('file-send-next'));
    await screen.findByTestId('file-send-preview');
    fireEvent.click(screen.getByTestId('file-send-next'));

    expect((await screen.findByRole('alert')).textContent).toContain('could not confirm');
    expect(screen.queryByTestId('file-send-preview')).toBeNull();
  });

  describe('after a reload', () => {
    const asked = { ...request, requestId: 'message-1' };

    it('shows a file that was sent as sent, and leaves the focus alone', async () => {
      mocks.get.mockResolvedValueOnce({
        data: { state: 'SENT', destination: 'me@example.com', url: null },
      });
      show(<FileSendCard request={asked} />);

      const done = await screen.findByTestId('file-send-done');
      expect(done.textContent).toContain('me@example.com');
      expect(screen.queryByTestId('file-send-card')).toBeNull();
      expect(done).not.toBe(document.activeElement);
      expect(mocks.get).toHaveBeenCalledWith('/workspace/deliveries/requests/message-1');
      expect(mocks.post).not.toHaveBeenCalled();
    });

    it.each(['UNCERTAIN', 'SENDING'])('says that it may have arrived when %s', async (state) => {
      mocks.get.mockResolvedValueOnce({ data: { state, destination: null, url: null } });
      show(<FileSendCard request={asked} />);

      expect((await screen.findByRole('alert')).textContent).toContain('could not confirm');
    });

    it('asks as before when nothing was sent, and names the message to the server', async () => {
      mocks.get.mockResolvedValueOnce({ data: { state: null, destination: null, url: null } });
      mocks.post.mockResolvedValueOnce({ data: preview });
      show(<FileSendCard request={asked} />);
      await waitFor(() =>
        expect(screen.getByTestId<HTMLButtonElement>('file-send-next').disabled).toBe(false),
      );
      fireEvent.click(screen.getByTestId('file-send-next'));
      await screen.findByTestId('file-send-preview');

      expect(mocks.post).toHaveBeenCalledWith('/workspace/deliveries', {
        ...asked,
        language: 'en',
      });
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('still works when that cannot be read', async () => {
      mocks.get.mockRejectedValueOnce(new ApiClientError({ message: 'x', status: 503 }));
      show(<FileSendCard request={asked} />);

      await waitFor(() =>
        expect(screen.getByTestId<HTMLButtonElement>('file-send-next').disabled).toBe(false),
      );
    });
  });

  it('cancels on the server too', async () => {
    mocks.post.mockResolvedValueOnce({ data: preview });
    mocks.delete.mockResolvedValue({ data: undefined });
    show(<FileSendCard request={request} />);
    fireEvent.click(screen.getByTestId('file-send-next'));
    await screen.findByTestId('file-send-preview');
    fireEvent.click(screen.getByTestId('file-send-cancel'));

    expect(screen.getByRole('status').textContent).toBe('Nothing was sent.');
    expect(mocks.delete).toHaveBeenCalledWith('/workspace/deliveries/d1');
  });
});
