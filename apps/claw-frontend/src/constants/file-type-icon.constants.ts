import {
  BookOpen,
  Box,
  CalendarDays,
  Captions,
  Contact,
  FileCode,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';

import type { FileTypeDescriptor } from '@/types/file-type-icon.types';

const SHEET: FileTypeDescriptor = {
  Icon: FileSpreadsheet,
  tone: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400',
};
const DOCUMENT: FileTypeDescriptor = {
  Icon: FileText,
  tone: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400',
};
const BOOK: FileTypeDescriptor = {
  Icon: BookOpen,
  tone: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400',
};
const CALENDAR: FileTypeDescriptor = {
  Icon: CalendarDays,
  tone: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-400',
};
const PERSON: FileTypeDescriptor = {
  Icon: Contact,
  tone: 'bg-slate-100 text-slate-700 dark:bg-slate-900/30 dark:text-slate-400',
};
const SUBTITLES: FileTypeDescriptor = {
  Icon: Captions,
  tone: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400',
};
const NOTEBOOK: FileTypeDescriptor = {
  Icon: FileCode,
  tone: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
};
const SHAPE: FileTypeDescriptor = {
  Icon: Box,
  tone: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
};

/**
 * Types whose name misleads the word checks in `getFileTypeDescriptor` (an EPUB's contains "zip", a calendar is
 * "text"), by MIME type and by file ending for a file the browser gave no type.
 */
export const EXACT_FILE_TYPE_DESCRIPTORS: ReadonlyMap<string, FileTypeDescriptor> = new Map([
  ['application/epub+zip', BOOK],
  ['epub', BOOK],
  ['application/vnd.oasis.opendocument.text', DOCUMENT],
  ['odt', DOCUMENT],
  ['ods', SHEET],
  ['application/vnd.apache.parquet', SHEET],
  ['parquet', SHEET],
  ['text/tab-separated-values', SHEET],
  ['tsv', SHEET],
  ['text/calendar', CALENDAR],
  ['ics', CALENDAR],
  ['text/vcard', PERSON],
  ['vcf', PERSON],
  ['application/x-subrip', SUBTITLES],
  ['srt', SUBTITLES],
  ['text/vtt', SUBTITLES],
  ['vtt', SUBTITLES],
  ['ipynb', NOTEBOOK],
  ['model/stl', SHAPE],
  ['stl', SHAPE],
]);
