import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GmailAttachmentList } from '@/components/workspace/gmail/gmail-attachment-list';

vi.mock('@/utilities', () => ({
  getAccessToken: () => 'session-token',
  logger: { warn: vi.fn() },
}));

const t = (key: string): string => key;
const attachment = {
  fileServiceFileId: 'file/1',
  filename: 'invoice.html',
  mimeType: 'text/html',
  sizeBytes: 12,
};
const made: Blob[] = [];
let savedAs: string[] = [];

function stubFetch(ok: boolean): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 401,
    blob: async () => new Blob(['<script>alert(1)</script>'], { type: 'text/html' }),
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  made.length = 0;
  savedAs = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((value) => {
    made.push(value as Blob);
    return 'blob:attachment';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    savedAs.push(`${this.getAttribute('href') ?? ''}|${this.download}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const downloadButton = (): HTMLElement =>
  screen.getByRole('button', { name: 'gmail.message.download' });

describe('GmailAttachmentList download', () => {
  it('has no link to the API, which a plain navigation could not authenticate', () => {
    const { container } = render(<GmailAttachmentList attachments={[attachment]} t={t} />);

    expect(container.querySelector('a[href*="/api/"]')).toBeNull();
  });

  it('fetches with the session and saves the bytes as a file that cannot open as a page', async () => {
    const fetchMock = stubFetch(true);
    render(<GmailAttachmentList attachments={[attachment]} t={t} />);

    await userEvent.click(downloadButton());

    await waitFor(() => expect(savedAs).toEqual(['blob:attachment|invoice.html']));
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/v1/files/download/file%2F1', {
      headers: { Authorization: 'Bearer session-token' },
    });
    expect(made.map((blob) => blob.type)).toEqual(['text/plain;charset=utf-8']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so, and saves nothing, when the download is refused', async () => {
    stubFetch(false);
    render(<GmailAttachmentList attachments={[attachment]} t={t} />);

    await userEvent.click(downloadButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('gmail.message.downloadFailed');
    expect(savedAs).toEqual([]);
    expect(made).toEqual([]);
  });
});
