import { describe, expect, it } from 'vitest';

import {
  CONTROL_CHARS,
  DEFAULT_FILENAME_BASE,
  DOT_RUN,
  EXECUTABLE_SEGMENT,
  FILE_TITLE_MAX_CHARS,
  FILENAME_BASE_MAX_CHARS,
  MAX_DOWNLOAD_FILENAME_LENGTH,
  PROMPT_TITLE_MAX_WORDS,
  REQUEST_FILLER_WORDS,
  SAFE_FILENAME_PATTERN,
  UNSAFE_FILENAME_CHARS,
} from '../constants/file-asset.constants';
import {
  XLSX_MAX_SHEET_NAME,
  XLSX_SHEET_NAME_FORBIDDEN,
} from '../constants/document-render.constants';
import { BlockKind } from '../enums/document-node.enum';
import { safeDownloadFilename } from '../utilities/file-asset.utility';
import {
  deriveFileIdentity,
  filenameBase,
  titleFromPrompt,
} from '../utilities/file-identity.utility';
import { parseMarkdownDocument } from '../utilities/markdown-document.utility';
import { safeSheetName, sheetsFor } from '../utilities/xlsx-workbook.utility';
import { trimChars, trimEndChars } from '../../../common/utilities/trim-chars.utility';
import { cpuMs } from '../../../common/utilities/__tests__/cpu-time.fixtures';

// The functions as they were before 2026-11-29, with their regex trims, as the parity oracle.
function oldPlain(text: string): string {
  return text.replaceAll(CONTROL_CHARS, ' ').replaceAll(/\s+/gu, ' ').trim();
}

function oldClip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function oldFilenameBase(title: string): string {
  const base = title
    .replaceAll(UNSAFE_FILENAME_CHARS, ' ')
    .replaceAll(DOT_RUN, ' ')
    .replaceAll(EXECUTABLE_SEGMENT, ' $1')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .replaceAll(/^[. ]+|[. ]+$/gu, '')
    .slice(0, FILENAME_BASE_MAX_CHARS)
    .trim();
  return base.length > 0 ? base : DEFAULT_FILENAME_BASE;
}

function oldTitleFromPrompt(prompt: string): string {
  const words = oldPlain(prompt)
    .split(' ')
    .filter((word) => word.length > 0);
  const start = words.findIndex(
    (word) => !REQUEST_FILLER_WORDS.includes(word.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '')),
  );
  if (start < 0) return '';
  const title = words
    .slice(start, start + PROMPT_TITLE_MAX_WORDS)
    .join(' ')
    .replaceAll(/[.,;:!?]+$/gu, '');
  return oldClip(title.charAt(0).toLocaleUpperCase() + title.slice(1), FILE_TITLE_MAX_CHARS);
}

function oldSafeDownloadFilename(requested: string | null, extension: string): string {
  const base = (requested ?? '')
    .replace(/\.[A-Za-z0-9]{1,8}$/u, '')
    .replace(SAFE_FILENAME_PATTERN, '-')
    .replaceAll(/-{2,}/gu, '-')
    .replaceAll(/^[-. ]+|[-. ]+$/gu, '')
    .slice(0, MAX_DOWNLOAD_FILENAME_LENGTH);
  return `${base.length > 0 ? base : 'claw-file'}.${extension}`;
}

function oldSafeSheetName(name: string): string {
  const cleaned = name
    .replaceAll(XLSX_SHEET_NAME_FORBIDDEN, ' ')
    .replaceAll(/^'+|'+$/gu, '')
    .trim();
  return (cleaned.length > 0 ? cleaned : 'Sheet').slice(0, XLSX_MAX_SHEET_NAME);
}

function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

const TOKENS = [
  '.',
  ' ',
  '-',
  "'",
  ',',
  ';',
  ':',
  '!',
  '?',
  '..',
  '. ',
  ' .',
  '--',
  "''",
  'a',
  'B',
  '1',
  'é',
  '_',
  '\n',
  '\t',
  'ع',
  '.exe',
  'setup',
  'make',
  'me',
  'pdf',
  'please',
  'Plan',
  '[',
  '/',
  '*',
];

function sample(random: () => number): string {
  const length = Math.floor(random() * 18);
  return Array.from({ length }, () => TOKENS[Math.floor(random() * TOKENS.length)] ?? '').join('');
}

describe('name and title trims match the old regexes', () => {
  it('trimChars and trimEndChars equal the regex trims on 20,000 inputs', () => {
    const random = rng(29);
    for (let index = 0; index < 20_000; index += 1) {
      const text = sample(random);
      expect(trimChars(text, '. ')).toBe(text.replaceAll(/^[. ]+|[. ]+$/gu, ''));
      expect(trimChars(text, '-. ')).toBe(text.replaceAll(/^[-. ]+|[-. ]+$/gu, ''));
      expect(trimChars(text, "'")).toBe(text.replaceAll(/^'+|'+$/gu, ''));
      expect(trimEndChars(text, '.,;:!?')).toBe(text.replaceAll(/[.,;:!?]+$/gu, ''));
    }
  });

  it('the four public functions answer as before on 8,000 inputs each', () => {
    const random = rng(1129);
    for (let index = 0; index < 8_000; index += 1) {
      const text = sample(random);
      expect({ text, value: filenameBase(text) }).toEqual({ text, value: oldFilenameBase(text) });
      expect({ text, value: titleFromPrompt(text) }).toEqual({
        text,
        value: oldTitleFromPrompt(text),
      });
      expect({ text, value: safeDownloadFilename(text, 'pdf') }).toEqual({
        text,
        value: oldSafeDownloadFilename(text, 'pdf'),
      });
      expect({ text, value: safeSheetName(text) }).toEqual({ text, value: oldSafeSheetName(text) });
    }
  });
});

describe('name and title trims stay linear on 200,000 hostile characters', () => {
  const within = (run: () => unknown): void => {
    const started = cpuMs();
    run();
    expect(cpuMs() - started).toBeLessThan(2000);
  };

  it('a prompt word of dots that does not end in a dot', () => {
    within(() => expect(titleFromPrompt(`make ${'.'.repeat(200_000)}x`)).toHaveLength(120));
  });

  it('a title of dot-space pairs between two letters', () => {
    within(() => expect(filenameBase(`a${'. '.repeat(100_000)}b`)).toHaveLength(80));
  });

  it('a requested download name of spaces between two letters', () => {
    within(() => expect(safeDownloadFilename(`a${' '.repeat(200_000)}b`, 'pdf')).toHaveLength(124));
  });

  it('a sheet name of apostrophes between two letters', () => {
    within(() => expect(safeSheetName(`a${"'".repeat(200_000)}b`)).toHaveLength(31));
  });

  it('through the real entry points: a generated file and a workbook', () => {
    within(() => {
      const identity = deriveFileIdentity('plain text', `make ${'!'.repeat(200_000)}x`, 'TXT');
      expect(identity.title.length).toBeLessThanOrEqual(120);
    });
    within(() => {
      const blocks = parseMarkdownDocument(`# a${"'".repeat(200_000)}b\n\n| x |\n| --- |\n| 1 |\n`);
      expect(blocks.some((block) => block.kind === BlockKind.TABLE)).toBe(true);
      const [sheet] = sheetsFor(blocks, { title: 'T', rtl: false, language: null });
      expect(sheet?.name).toHaveLength(31);
    });
  });
});
