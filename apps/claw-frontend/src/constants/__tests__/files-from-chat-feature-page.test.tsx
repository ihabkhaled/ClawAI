import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import {
  FILE_FORMAT_FAMILY,
  FileAction,
  FileEngineId,
  FileFormat,
  FileInputFamily,
  FileOpType,
  findFileCapability,
} from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { FeatureCapabilityPage } from '@/components/marketing/features/feature-capability-page';
import { FeaturePageTeaser } from '@/components/marketing/features/feature-page-teaser';
import { FEATURES_CLUSTER_CONTENT_BY_LOCALE } from '@/constants/features-cluster-content.constants';
import {
  FEATURES_CAPABILITY_ORDER,
  FEATURES_FILES_REVIEW_DATE,
  FEATURES_RELATED_PATHS,
  getFeatureCapabilityPath,
  getFeatureCapabilityReviewDate,
  getFeatureCapabilitySlug,
} from '@/constants/features-cluster.constants';
import {
  FEATURE_REQUEST_EXAMPLES_ID,
  FILE_REQUEST_EXAMPLES,
  FILES_FROM_CHAT_SECTION_IDS,
} from '@/constants/files-from-chat.constants';
import { MARKETING_FOOTER_FEATURE_PATHS } from '@/constants/marketing-footer.constants';
import { MARKETING_NAV_LINKS } from '@/constants/marketing-nav.constants';
import { Direction } from '@/enums/direction.enum';
import { FeatureCapability } from '@/enums/feature-capability.enum';
import { Locale } from '@/enums/locale.enum';
import type { FeatureCapabilityContent } from '@/types/features-cluster.types';
import { getPageBySlugAndLocale } from '@/utilities/content-registry.utility';
import { getDirection, getHtmlLanguage } from '@/utilities/locale.utility';

/**
 * The public page for creating, converting, editing and delivering files in chat (rule 66). Its claims are
 * tied to the code: every format it names is in the capability matrix, and every number it states is the
 * default of the setting that enforces it, in all 13 languages.
 */
const FILES = FeatureCapability.FILES_FROM_CHAT;
const LOCALES = Object.values(Locale);
const FOREIGN = LOCALES.filter((locale) => locale !== Locale.EN);
const REPO = path.resolve(__dirname, '../../../../..');
const requestLocale = vi.hoisted(() => ({ value: 'en' }));

vi.mock('next/headers', () => ({
  headers: async (): Promise<Headers> => new Headers({ 'x-claw-locale': requestLocale.value }),
}));

function page(locale: Locale): FeatureCapabilityContent {
  return FEATURES_CLUSTER_CONTENT_BY_LOCALE[locale].capabilities[FILES];
}

function strings(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(strings) : [];
}

/** Everything a reader sees, without section ids and SEO keywords. */
function copy(locale: Locale): string[] {
  const { seo, sections, ...rest } = page(locale);
  const visible = sections.map(({ heading, paragraphs, items }) => ({
    heading,
    paragraphs,
    items,
  }));
  return strings([seo.title, seo.description, visible, rest]);
}

function sectionText(locale: Locale, id: string): string {
  const section = page(locale).sections.find((entry) => entry.id === id);
  return strings([section?.heading, section?.paragraphs, section?.items]).join('\n');
}

/** Format names and codes: the Latin upper-case words ("PDF", also in "PDFs") that no translation may change. */
function codes(text: string): string[] {
  return [
    ...new Set(text.match(/(?<![A-Za-z])(?:7Z|TAR\.GZ|[A-Z][A-Z0-9]+)(?=s?(?![A-Za-z]))/gu)),
  ].sort();
}

/** Every number in the text, whatever digits the language writes it with. */
function numbers(text: string): string[] {
  const latin = text
    .replaceAll(/[٠-٩]/gu, (digit) => String(digit.codePointAt(0)! - 0x06_60))
    .replaceAll(/[۰-۹]/gu, (digit) => String(digit.codePointAt(0)! - 0x06_f0))
    .replaceAll(/[०-९]/gu, (digit) => String(digit.codePointAt(0)! - 0x09_66));
  return (latin.match(/(?<![A-Za-z\d])\d+(?![A-Za-z\d]*Z)/gu) ?? []).sort();
}

describe('files from chat: page structure', () => {
  it.each(LOCALES)(
    '%s: has every section, every list item, every example and six questions',
    (locale) => {
      const english = page(Locale.EN);
      const content = page(locale);
      expect(content.sections.map((section) => section.id)).toEqual(
        Object.values(FILES_FROM_CHAT_SECTION_IDS),
      );
      expect(content.sections.map((section) => section.items?.length ?? 0)).toEqual(
        english.sections.map((section) => section.items?.length ?? 0),
      );
      expect(Object.keys(content.requestExamples?.outcomes ?? {}).sort()).toEqual(
        [...LOCALES].sort(),
      );
      expect(content.faq).toHaveLength(6);
    },
  );

  it.each(FOREIGN)('%s: nothing is left in English', (locale) => {
    const english = new Set(copy(Locale.EN));
    // One word can be the same in two languages ("Audio", "Archives"); a phrase cannot.
    const copied = copy(locale).filter(
      (text) => english.has(text) && /[a-z]{3,} .*[a-z]{3,}/u.test(text),
    );
    expect(copied).toEqual([]);
  });

  it.each(LOCALES)('%s: names exactly the same formats and codes as the English page', (locale) => {
    for (const id of Object.values(FILES_FROM_CHAT_SECTION_IDS)) {
      expect(codes(sectionText(locale, id)), id).toEqual(codes(sectionText(Locale.EN, id)));
    }
  });

  it.each(LOCALES)('%s: states exactly the same numbers in the limits', (locale) => {
    // The list holds every limit. Its paragraphs state none; Japanese writes "daily" with a digit there.
    const limits = (entry: Locale): string =>
      strings(page(entry).sections.at(-1)?.items).join('\n');
    expect(numbers(limits(locale))).toEqual(numbers(limits(Locale.EN)));
    expect(numbers(limits(Locale.EN)).length).toBeGreaterThan(8);
  });

  it.each(LOCALES)('%s: never says open source, and promises no platform download', (locale) => {
    const text = copy(locale).join('\n');
    expect(text).not.toMatch(
      /open[- ]source|código abierto|código aberto|logiciel libre|quelloffen|исходным кодом|открытым исходным|مفتوح المصدر|متن‌?باز|オープンソース|开源|โอเพนซอร์ส|ओपन[- ]सोर्स/iu,
    );
    expect(text).not.toMatch(/youtube|tiktok|instagram|facebook/iu);
  });

  it('gives every language one request, written in that language', () => {
    expect(Object.keys(FILE_REQUEST_EXAMPLES).sort()).toEqual([...LOCALES].sort());
    expect(new Set(Object.values(FILE_REQUEST_EXAMPLES)).size).toBe(LOCALES.length);
    for (const request of Object.values(FILE_REQUEST_EXAMPLES)) {
      expect(request.split(' ').length, request).toBeLessThanOrEqual(5);
    }
  });
});

describe('files from chat: claims match the code', () => {
  const formatOf = (name: string): FileFormat => name.toLowerCase() as FileFormat;
  const itemFormats = (id: string, index: number): FileFormat[] => {
    const body = page(Locale.EN).sections.find((section) => section.id === id)?.items?.[index]
      ?.body;
    const spelled = (body ?? '').replaceAll('Markdown', 'MD').replaceAll('Parquet', 'PARQUET');
    return codes(spelled).map(formatOf);
  };
  const can = (
    source: FileFormat,
    output: FileFormat,
    action = FileAction.CONVERT,
    ops: FileOpType[] = [],
    engine?: FileEngineId,
  ): boolean =>
    findFileCapability({
      input: FILE_FORMAT_FAMILY[source],
      source,
      action,
      output,
      ops,
      engine,
    }) !== null;

  it('names only real formats', () => {
    const known = new Set<string>(Object.values(FileFormat));
    const notFormats = new Set(['3d', 'latex']);
    for (const id of [FILES_FROM_CHAT_SECTION_IDS.CREATE, FILES_FROM_CHAT_SECTION_IDS.CONVERT]) {
      const named = codes(sectionText(Locale.EN, id)).map((name) => name.toLowerCase());
      expect(named.filter((name) => !known.has(name) && !notFormats.has(name))).toEqual([]);
    }
  });

  it('can create every format in the "write a new file" lists', () => {
    for (const index of [0, 1, 2, 3]) {
      const formats = itemFormats(FILES_FROM_CHAT_SECTION_IDS.CREATE, index);
      expect(formats.length).toBeGreaterThan(0);
      for (const output of formats) {
        const row = findFileCapability({
          input: FileInputFamily.NONE,
          action: FileAction.CREATE,
          output,
        });
        expect(row, output).not.toBeNull();
      }
    }
  });

  it('converts between every pair of data formats it names, and out to SQL', () => {
    const formats = itemFormats(FILES_FROM_CHAT_SECTION_IDS.CONVERT, 0);
    expect(formats).toContain(FileFormat.SQL);
    const readable = formats.filter((format) => format !== FileFormat.SQL);
    for (const source of readable) {
      for (const output of formats) {
        expect(can(source, output), `${source} to ${output}`).toBe(true);
      }
    }
  });

  it('converts every picture type it names', () => {
    const inputs = ['png', 'jpg', 'webp', 'gif', 'tiff', 'bmp', 'heic', 'svg'] as FileFormat[];
    const outputs = ['png', 'jpg', 'webp', 'gif', 'tiff', 'bmp', 'ico', 'pdf'] as FileFormat[];
    expect(itemFormats(FILES_FROM_CHAT_SECTION_IDS.CONVERT, 1)).toEqual(
      [...new Set([...inputs, ...outputs])].sort(),
    );
    for (const source of inputs) {
      for (const output of outputs) {
        expect(can(source, output), `${source} to ${output}`).toBe(true);
      }
    }
  });

  it('does what it says for media, PDF pages, scans and archives', () => {
    const { MP3, WAV, M4A, OGG, OPUS, FLAC, MP4, MOV, WEBM, MKV, GIF, PNG, JPG } = FileFormat;
    const { PDF, TXT, MD, DOCX, XLSX, CSV, ZIP, SEVEN_Z, TAR, TAR_GZ, RAR } = FileFormat;
    for (const output of [MP3, WAV, M4A, OGG, OPUS, FLAC]) {
      expect(can(MP4, output), output).toBe(true);
      expect(can(MP3, output), output).toBe(true);
    }
    for (const output of [MP4, MOV, WEBM, MKV, GIF, PNG]) {
      expect(can(MP4, output), output).toBe(true);
    }
    for (const output of [PNG, JPG, TXT]) {
      expect(can(PDF, output), output).toBe(true);
    }
    for (const output of [TXT, MD, DOCX, PDF, XLSX, CSV]) {
      expect(can(JPG, output, FileAction.CONVERT, [], FileEngineId.OCR), output).toBe(true);
    }
    for (const output of [ZIP, SEVEN_Z, TAR, TAR_GZ]) {
      expect(can(DOCX, output, FileAction.ARCHIVE), output).toBe(true);
      expect(can(RAR, output), output).toBe(true);
    }
    expect(can(DOCX, RAR, FileAction.ARCHIVE)).toBe(false);
  });

  it('translates in place exactly the document types it names', () => {
    const body = page(Locale.EN).sections.find(
      (section) => section.id === FILES_FROM_CHAT_SECTION_IDS.WHOLE_FILE,
    )?.items?.[0].body;
    const translated = Object.values(FileFormat).filter((format) =>
      can(format, format, FileAction.EDIT, [FileOpType.TRANSLATE], FileEngineId.TRANSLATE),
    );
    const named = codes((body ?? '').replaceAll('Markdown', 'MD')).map(formatOf);
    expect(named.filter((format) => format !== FileFormat.PDF).sort()).toEqual(translated.sort());
  });

  it('names every language the scan reader has, and no other', async () => {
    const scans = page(Locale.EN).sections.at(-1)?.items?.[3]?.body ?? '';
    const named = (/ in (.+)\.$/u.exec(scans)?.[1] ?? '').split(/, | or /u);
    // Tesseract codes; "chi_sim" and "chi_tra" are both Chinese to a reader.
    const source = path.join(
      REPO,
      'packages/shared-convert/src/settings/ocr-languages.constants.ts',
    );
    const { OCR_LANGUAGES } = (await import(/* @vite-ignore */ source)) as {
      OCR_LANGUAGES: readonly string[];
    };
    const names = new Intl.DisplayNames('en', { type: 'language' });
    const readable = OCR_LANGUAGES.map((code) => names.of(code.startsWith('chi') ? 'zh' : code));
    expect(named.sort()).toEqual([...new Set(readable)].sort());
  });

  it('says that Office to PDF is not available, and the matrix agrees', () => {
    for (const source of [FileFormat.DOCX, FileFormat.XLSX, FileFormat.PPTX]) {
      expect(can(source, FileFormat.PDF), source).toBe(false);
    }
    const limits = sectionText(Locale.EN, FILES_FROM_CHAT_SECTION_IDS.LIMITS);
    expect(limits).toContain('no conversion of Word, Excel or PowerPoint files to PDF');
    expect(page(Locale.EN).faq[1]?.answer).toMatch(/^Not with the same page layout/u);
  });

  it('states the defaults of the settings that enforce the limits', async () => {
    const settings = new Map<string, unknown>();
    const collect = (value: unknown, seen: Set<unknown>): void => {
      if (typeof value !== 'object' || value === null || seen.has(value)) {
        return;
      }
      seen.add(value);
      if ('key' in value && 'default' in value) {
        settings.set(String(value.key), value.default);
        return;
      }
      for (const child of Object.values(value)) {
        collect(child, seen);
      }
    };
    for (const file of [
      'packages/shared-convert/src/settings/convert-worker.settings.ts',
      'packages/shared-convert/src/settings/video.settings.ts',
      'packages/shared-convert/src/settings/ocr.settings.ts',
      'apps/claw-workspace-service/src/modules/tunable-settings/settings/delivery.settings.ts',
    ]) {
      const source = path.join(REPO, file);
      expect(existsSync(source), file).toBe(true);
      collect({ ...((await import(/* @vite-ignore */ source)) as object) }, new Set());
    }
    const value = (key: string): number => Number(settings.get(key));
    const mebibytes = (key: string): number => value(key) / 1_048_576;
    const [job, video, audio, scans, delivery] =
      page(Locale.EN)
        .sections.at(-1)
        ?.items?.map((item) => item.body) ?? [];

    expect(job).toBe(
      `Up to ${mebibytes('convert.maxInputBytes')} MB of files. A PDF can have up to ${value('convert.maxPages')} pages.`,
    );
    expect(video).toBe(
      `Up to ${value('convert.video.maxDurationSec')} seconds, ${mebibytes('convert.video.maxInputBytes')} MB and ${value('convert.video.maxHeight')}p. A GIF runs up to ${value('convert.video.gif.maxDurationSec')} seconds.`,
    );
    expect(audio).toBe(
      `Up to ${value('convert.audio.maxDurationSec') / 60} minutes and ${mebibytes('convert.audio.maxInputBytes')} MB.`,
    );
    expect(scans).toContain(`Up to ${value('convert.ocr.maxPages')} pages`);
    expect(delivery).toBe(
      `Up to ${value('delivery.email_max_bytes') / 1_000_000} MB by email and ${value('delivery.drive_max_bytes') / 1_000_000} MB to Google Drive.`,
    );
  });
});

describe('files from chat: wired into the site', () => {
  it('is published and indexable in every language with its own review date', () => {
    expect(getFeatureCapabilityReviewDate(FILES)).toBe(FEATURES_FILES_REVIEW_DATE);
    for (const locale of LOCALES) {
      const entry = getPageBySlugAndLocale(getFeatureCapabilitySlug(FILES), locale);
      expect(entry?.title, locale).toBe(page(locale).seo.title);
      expect(entry?.lastReviewed, locale).toBe(FEATURES_FILES_REVIEW_DATE);
    }
  });

  it('is reachable from the header through the features hub, from the footer and from related pages', () => {
    const own = getFeatureCapabilityPath(FILES);
    expect(MARKETING_NAV_LINKS.map((link) => link.href)).toContain('/features');
    expect(FEATURES_CAPABILITY_ORDER).toContain(FILES);
    expect(MARKETING_FOOTER_FEATURE_PATHS).toContain(own);
    for (const related of [
      FeatureCapability.SMART_ATTACHMENTS,
      FeatureCapability.FILE_AND_DOCUMENT_HANDLING,
      FeatureCapability.CONVERSATION_TOOLS,
      FeatureCapability.LINKS_IN_CHAT,
    ]) {
      expect(FEATURES_RELATED_PATHS[related], related).toContain(own);
    }
  });

  it('is introduced on the homepage and on pricing', () => {
    for (const file of ['page.tsx', 'pricing/page.tsx']) {
      const source = readFileSync(path.join(__dirname, '../../app/(marketing)', file), 'utf8');
      expect(source, file).toContain(
        '<FeaturePageTeaser locale={locale} capability={FeatureCapability.FILES_FROM_CHAT} />',
      );
    }
  });

  it.each(LOCALES)(
    '%s: renders one h1, every list and each request in its own language',
    async (locale) => {
      requestLocale.value = locale;
      const { container, unmount } = render(await FeatureCapabilityPage({ capability: FILES }));
      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

      const examples = container.querySelector(`#${FEATURE_REQUEST_EXAMPLES_ID}`);
      const quotes = [...(examples?.querySelectorAll('q') ?? [])];
      expect(quotes.map((quote) => quote.textContent)).toEqual(
        LOCALES.map((entry) => FILE_REQUEST_EXAMPLES[entry]),
      );
      expect(quotes.map((quote) => quote.getAttribute('lang'))).toEqual(
        LOCALES.map(getHtmlLanguage),
      );
      expect(quotes.filter((quote) => quote.getAttribute('dir') === Direction.RTL)).toHaveLength(
        LOCALES.filter((entry) => getDirection(entry) === Direction.RTL).length,
      );

      const limits = container.querySelector(`#${FILES_FROM_CHAT_SECTION_IDS.LIMITS}`);
      expect(limits?.querySelectorAll('li')).toHaveLength(6);
      // The section list at the top links to every block that exists.
      const anchors = [...container.querySelectorAll('nav a[href^="#"]')];
      expect(anchors.length).toBeGreaterThanOrEqual(10);
      for (const anchor of anchors) {
        const target = (anchor.getAttribute('href') ?? '').slice(1);
        expect(container.querySelector(`[id="${target}"]`), target).not.toBeNull();
      }
      unmount();
    },
  );

  it.each(LOCALES)('%s: the teaser links to the page in that language', (locale) => {
    const { unmount } = render(<FeaturePageTeaser locale={locale} capability={FILES} />);
    const link = screen.getByRole('link', { name: page(locale).title });
    expect(link.getAttribute('href')).toContain(getFeatureCapabilityPath(FILES));
    unmount();
  });
});
