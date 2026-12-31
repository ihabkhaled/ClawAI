import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AnswerBody } from '@/components/chat/answer-body/answer-body';
import { AnswerPicturesState } from '@/enums/answer-pictures-state.enum';
import { chatRepository } from '@/repositories/chat/chat.repository';
import { filesRepository } from '@/repositories/files/files.repository';
import { pictureFilename } from '@/utilities/answer-pictures.utility';

vi.mock('@/lib/i18n', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useTranslation: () => ({ t: (key: string) => key, locale: 'en' }),
}));

const PICTURE = {
  fileId: 'f-1',
  title: 'A red bridge',
  url: 'https://www.news.example/story',
  width: 640,
  height: 480,
};
const SOURCES = { citations: [{ index: 1, url: PICTURE.url, title: PICTURE.title }] };
const READY = { state: AnswerPicturesState.READY, items: [PICTURE] };

function show(metadata: unknown, createdAt = new Date().toISOString()): void {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <AnswerBody content="Answer." metadata={metadata} message={{ id: 'm-1', createdAt }} />
    </QueryClientProvider>,
  );
}

describe('picture cards under an answer', () => {
  const settings = vi.spyOn(chatRepository, 'getAnswerPicturesSettings');
  const open = vi.spyOn(chatRepository, 'openAnswerPictures');
  const download = vi.spyOn(filesRepository, 'downloadBlob');

  beforeEach(() => {
    settings
      .mockReset()
      .mockResolvedValue({ enabled: true, windowMinutes: 60, workMaxSeconds: 180 });
    open.mockReset().mockResolvedValue(READY);
    download.mockReset().mockResolvedValue(new Blob(['x'], { type: 'image/jpeg' }));
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:own-copy');
    vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
  });

  it('asks for a fresh answer and shows our copy with a link to its page', async () => {
    show(SOURCES);

    const enlarge = await screen.findByRole('button', { name: /enlarge A red bridge/ });
    expect(open).toHaveBeenCalledExactlyOnceWith('m-1');
    expect(enlarge.querySelector('img')).toHaveAttribute('src', 'blob:own-copy');
    const link = screen.getByRole('link', { name: /news\.example/ });
    expect(link).toHaveAttribute('href', PICTURE.url);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveTextContent('news.example');
  });

  it('enlarges in place, with the source link and a download', async () => {
    show(SOURCES);
    fireEvent.click(await screen.findByRole('button', { name: /enlarge/ }));

    const dialog = within(await screen.findByRole('dialog'));
    expect(dialog.getByRole('img', { name: 'A red bridge' })).toHaveAttribute(
      'src',
      'blob:own-copy',
    );
    const save = dialog.getByRole('link', { name: /download/ });
    expect(save).toHaveAttribute('href', 'blob:own-copy');
    expect(save).toHaveAttribute('download', 'A red bridge.jpg');
    expect(dialog.getByRole('link', { name: /openPage/ })).toHaveAttribute('href', PICTURE.url);
  });

  it('never points the browser at the other website for the picture', async () => {
    show(SOURCES);
    await screen.findByRole('button', { name: /enlarge/ });

    for (const image of document.querySelectorAll('img')) {
      expect(image.getAttribute('src')).toMatch(/^blob:/u);
    }
  });

  it('keeps the title and the source link when the copy has expired', async () => {
    download.mockRejectedValue(new Error('404'));
    show(SOURCES);

    expect(await screen.findByText('answerPictures.unavailable')).toBeInTheDocument();
    expect(screen.getByText('A red bridge')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /news\.example/ })).toHaveAttribute(
      'href',
      PICTURE.url,
    );
    expect(document.querySelector('img')).toBeNull();
  });

  it('reads finished cards from the message, however old, without asking', async () => {
    show({ ...SOURCES, answerPictures: READY }, '2020-01-01T00:00:00.000Z');

    await screen.findByRole('button', { name: /enlarge/ });
    expect(open).not.toHaveBeenCalled();
  });

  it.each([
    ['the switch is off', { ...SOURCES, answerPictures: READY }, false, undefined],
    ['the answer is old', SOURCES, true, '2020-01-01T00:00:00.000Z'],
    [
      'nothing was found before',
      { ...SOURCES, answerPictures: { state: 'NONE' } },
      true,
      undefined,
    ],
  ])('asks and shows nothing when %s', async (_label, metadata, enabled, createdAt) => {
    settings.mockResolvedValue({ enabled, windowMinutes: 60, workMaxSeconds: 180 });
    show(metadata, createdAt);

    await waitFor(() => expect(settings).toHaveBeenCalled());
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'answerPictures.title' })).toBeNull();
  });

  it('keeps asking while the cards are made, and stops at the server time limit', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      settings.mockResolvedValue({ enabled: true, windowMinutes: 60, workMaxSeconds: 30 });
      open.mockResolvedValue({ state: AnswerPicturesState.WORKING, items: [] });
      show(SOURCES);
      await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
      await vi.advanceTimersByTimeAsync(120_000);
      expect(open).toHaveBeenCalledTimes(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('asks nothing at all for an answer that used no pages', () => {
    show({});
    expect(settings).not.toHaveBeenCalled();
  });
});

describe('pictureFilename', () => {
  it.each([
    ['../../etc/passwd', 'etc passwd.jpg'],
    ['a.exe', 'a exe.jpg'],
    ['\u202Egpj.exe', 'gpj exe.jpg'],
    ['جسر أحمر', 'جسر أحمر.jpg'],
    ['***', 'news.example.jpg'],
  ])('turns %j into %j', (title, name) => {
    expect(pictureFilename(title, 'news.example')).toBe(name);
  });
});
