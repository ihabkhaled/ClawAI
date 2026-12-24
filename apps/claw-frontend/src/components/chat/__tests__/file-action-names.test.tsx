import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AttachmentFilePreview } from '@/components/chat/attachment-file-preview';
import { FileCompletedState } from '@/components/chat/file-completed-state';
import { AttachmentPreviewKind } from '@/enums/attachment-preview-kind.enum';
import type { Locale } from '@/enums/locale.enum';

// Real dictionaries in all 13 languages: a button's accessible name must begin with the word the
// sighted reader sees (WCAG 2.5.3 Label in Name) and then say which file it acts on.
const LOCALES = ['en', 'ar', 'de', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'pt', 'ru', 'th', 'zh'];
const localeState = vi.hoisted(() => ({ locale: 'en' }));

async function translate(key: string): Promise<string> {
  const { getDictionary } = await import('@/lib/i18n/translations');
  const { resolveTranslation } = await import('@/lib/i18n/translation-resolver');
  return resolveTranslation(getDictionary(localeState.locale as Locale), key);
}

vi.mock('@/lib/i18n', async () => {
  const { getDictionary } = await import('@/lib/i18n/translations');
  const { resolveTranslation } = await import('@/lib/i18n/translation-resolver');
  return {
    useTranslation: () => ({
      t: (key: string, params?: Record<string, string | number>) =>
        resolveTranslation(getDictionary(localeState.locale as Locale), key, params),
      locale: localeState.locale,
      dir: 'ltr',
    }),
  };
});
vi.mock('@/hooks/chat/use-attachment-file-preview', async () => {
  const { getDictionary } = await import('@/lib/i18n/translations');
  const { resolveTranslation } = await import('@/lib/i18n/translation-resolver');
  return {
    useAttachmentFilePreview: () => ({
      t: (key: string) => resolveTranslation(getDictionary(localeState.locale as Locale), key),
      isLoading: false,
      error: null,
      previewText: null,
      isPreviewTruncated: false,
      view: vi.fn(),
      download: vi.fn(),
    }),
  };
});

const CARD = {
  filename: 'q1-notes.pdf',
  format: 'pdf',
  sizeBytes: 3300,
  minutesLeft: null,
  isDownloading: false,
  downloadFailed: false,
  onDownload: vi.fn(),
  title: null,
  description: null,
};

describe.each(LOCALES)('file card button names in %s', (locale) => {
  beforeEach(() => {
    localeState.locale = locale;
  });

  it('names the file on the finished card Download, the visible word first', async () => {
    render(<FileCompletedState {...CARD} />);
    const visible = await translate('common.download');

    const button = screen.getByTestId('file-download');
    const name = button.getAttribute('aria-label') ?? button.textContent ?? '';
    expect(button.textContent?.trim()).toBe(visible);
    expect(name.startsWith(visible)).toBe(true);
    expect(name).toContain('q1-notes.pdf');
  });

  it('names the file on the attached card Open and Download, the visible word first', async () => {
    render(
      <AttachmentFilePreview
        fileId="f1"
        filename="q2-notes.pdf"
        mimeType="application/pdf"
        kind={AttachmentPreviewKind.Pdf}
      />,
    );
    const open = await translate('chat.attachment.view');
    const download = await translate('chat.attachment.download');

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(2);
    const [openButton, downloadButton] = buttons;
    expect(openButton?.textContent?.trim()).toBe(open);
    expect((openButton?.getAttribute('aria-label') ?? '').startsWith(open)).toBe(true);
    expect(openButton?.getAttribute('aria-label')).toContain('q2-notes.pdf');
    expect(downloadButton?.textContent?.trim()).toBe(download);
    expect((downloadButton?.getAttribute('aria-label') ?? '').startsWith(download)).toBe(true);
    expect(downloadButton?.getAttribute('aria-label')).toContain('q2-notes.pdf');
  });
});
