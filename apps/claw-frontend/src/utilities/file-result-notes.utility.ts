import { FILE_NOTE_CODES, FILE_PROJECT_ISSUE_KEYS } from '@/constants/file-reason.constants';
import { FILE_NOTE_MAX_NAMES } from '@/constants/file-studio.constants';
import type { FileErrorParams } from '@/types/file-card.types';
import type { TranslateFunction } from '@/types/i18n.types';

import { displayFileName } from './file-card.utility';
import { filledText } from './file-reason.utility';
import { countOf, listOf, textOf, textsOf, valueOf } from './unknown-record.utility';

const NOTES = 'chat.fileCard.notes';
const PROJECT_LISTS = ['notChecked', 'scripts', 'installHooks', 'externalAssets'] as const;

function nameList(names: readonly string[], locale: string | undefined): string {
  const shown = names.slice(0, FILE_NOTE_MAX_NAMES).map(displayFileName);
  return new Intl.ListFormat(locale, { type: 'unit' }).format(
    names.length > shown.length ? [...shown, '…'] : shown,
  );
}

function ocrNotes(ocr: unknown, locale: string | undefined, t: TranslateFunction): string[] {
  const confidence = valueOf(ocr, 'confidence');
  const pages = listOf(ocr, 'lowConfidencePages').map(String);
  return [
    ...(typeof confidence === 'number' && countOf(ocr, 'recognisedPages') > 0
      ? [t('chat.fileCard.ocr.confidence', { confidence: Math.floor(confidence) })]
      : []),
    ...(pages.length > 0
      ? [t('chat.fileCard.ocr.checkPages', { pages: nameList(pages, locale) })]
      : []),
  ];
}

function projectNotes(
  project: unknown,
  locale: string | undefined,
  t: TranslateFunction,
): string[] {
  const lists = PROJECT_LISTS.map((key) => ({ key, files: textsOf(project, key) }));
  return [
    ...(textsOf(project, 'parsed').length > 0 ? [t(`${NOTES}.verified`)] : []),
    ...lists
      .filter(({ files }) => files.length > 0)
      .map(({ key, files }) => t(`${NOTES}.${key}`, { files: nameList(files, locale) })),
  ];
}

/** What was wrong with a project that was refused, one sentence for each kind of problem with its files. */
export function fileProjectIssues(
  info: unknown,
  locale: string | undefined,
  t: TranslateFunction,
): string[] {
  const filesByKey = new Map<string, Set<string>>();
  for (const issue of listOf(info, 'issues')) {
    const key = FILE_PROJECT_ISSUE_KEYS.get(textOf(issue, 'kind'));
    const path = textOf(issue, 'path');
    if (key !== undefined && path !== '') {
      filesByKey.set(key, (filesByKey.get(key) ?? new Set()).add(path));
    }
  }
  return [...filesByKey].map(([key, files]) => t(key, { files: nameList([...files], locale) }));
}

/**
 * What the reader should know about a finished file, as sentences: how sure a scan reading is, what was not
 * translated, which project files were not checked. A note this build does not know is left out, never shown raw.
 */
export function fileResultNotes(
  info: unknown,
  locale: string | undefined,
  t: TranslateFunction,
): string[] {
  const skipped = countOf(info, 'skippedRows');
  const zones = textsOf(info, 'timeZones');
  const values: FileErrorParams = zones.length > 0 ? { zone: nameList(zones, locale) } : {};
  const notes = textsOf(info, 'notes')
    .filter((code) => FILE_NOTE_CODES.has(code))
    .map((code) => filledText(`${NOTES}.${code}`, values, t))
    .filter((text): text is string => text !== null);
  return [
    ...ocrNotes(valueOf(info, 'ocr'), locale, t),
    ...notes,
    ...(skipped > 0 ? [t(`${NOTES}.skippedRows`, { count: skipped })] : []),
    ...projectNotes(valueOf(info, 'project'), locale, t),
  ];
}
