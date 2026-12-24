import { FileFormat } from '@claw/shared-types';

import { LimitUnit } from '../../../common/enums';
import {
  BYTE_ORDER_MARK,
  LINE_BREAKS,
  MARKDOWN_CELL_SPLIT,
  MARKDOWN_FENCE,
  MARKDOWN_FENCE_END,
  MARKDOWN_PREFIX,
  TIMING_ARROW,
} from '../constants/document-translation.constants';
import {
  TextEncodingLabel,
  TranslationNote,
  TranslationReason,
} from '../enums/document-translation.enums';
import { TranslationError } from '../errors/translation.error';
import type { Draft, OpenedDocument, TextEncoding } from '../types/document-translation.types';

function detect(bytes: Buffer): TextEncoding {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { label: TextEncodingLabel.UTF16LE, bom: true };
  }
  if (bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { label: TextEncodingLabel.UTF16BE, bom: true };
  }
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  return { label: TextEncodingLabel.UTF8, bom };
}

/** Binary is refused, never decoded as text. */
function decode(bytes: Buffer, encoding: TextEncoding): string {
  let text: string;
  try {
    text = new TextDecoder(encoding.label, { fatal: true }).decode(bytes);
  } catch {
    throw TranslationError.corrupt(TranslationReason.NOT_TEXT);
  }
  if (text.includes('\0')) {
    throw TranslationError.corrupt(TranslationReason.NOT_TEXT);
  }
  return text;
}

function encode(text: string, encoding: TextEncoding): Buffer {
  const full = encoding.bom ? `${BYTE_ORDER_MARK}${text}` : text;
  if (encoding.label === TextEncodingLabel.UTF8) {
    return Buffer.from(full, 'utf8');
  }
  const bytes = Buffer.from(full, 'utf16le');
  return encoding.label === TextEncodingLabel.UTF16BE ? bytes.swap16() : bytes;
}

function oneLine(value: string): string {
  return value.replaceAll(/[\r\n]+/gu, ' ');
}

function tableCell(value: string): string {
  return oneLine(value).replaceAll(/(?<!\\)\|/gu, String.raw`\|`);
}

/** Blank text is not a unit: it stays where it is. */
function addUnit(draft: Draft, text: string, escape: (value: string) => string): void {
  if (text.trim() === '') {
    draft.pieces.push(text);
    return;
  }
  draft.pieces.push({ unit: draft.units.length, escape });
  draft.units.push({ parts: [text] });
}

/** A line of Markdown or text: its marker stays, its words are one unit (one per table cell). */
function addLine(draft: Draft, line: string, markdown: boolean): void {
  if (markdown && line.trimStart().startsWith('|')) {
    for (const [index, cell] of line.split(MARKDOWN_CELL_SPLIT).entries()) {
      draft.pieces.push(index === 0 ? '' : '|');
      addUnit(draft, cell, tableCell);
    }
    return;
  }
  const prefix = markdown ? (MARKDOWN_PREFIX.exec(line)?.[0] ?? '') : '';
  draft.pieces.push(prefix);
  addUnit(draft, line.slice(prefix.length), oneLine);
}

/** Counted before the text is split: a few megabytes of line breaks would become gigabytes of pieces. */
function assertLineCount(text: string, maxLines: number): void {
  let count = 1;
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code === 10 || (code === 13 && text.charCodeAt(at + 1) !== 10)) {
      count += 1;
    }
  }
  if (count > maxLines) {
    throw TranslationError.limit(maxLines, count, LimitUnit.LINES);
  }
}

/** Splits into [line, ending] pairs. */
function lines(text: string): [string, string][] {
  const split = text.split(LINE_BREAKS);
  const pairs: [string, string][] = [];
  for (let index = 0; index < split.length; index += 2) {
    pairs.push([split.at(index) ?? '', split.at(index + 1) ?? '']);
  }
  return pairs;
}

/** The fence that is open after this line, or '' outside code. */
function fenceAfter(line: string, open: string): string {
  if (open === '') {
    return MARKDOWN_FENCE.exec(line)?.[1] ?? '';
  }
  const end = MARKDOWN_FENCE_END.exec(line)?.[1] ?? '';
  return end.startsWith(open) ? '' : open;
}

function draftText(text: string, markdown: boolean): Draft {
  const draft: Draft = { units: [], pieces: [], notes: new Set() };
  let fence = '';
  for (const [line, ending] of lines(text)) {
    const next = markdown ? fenceAfter(line, fence) : '';
    if (fence === '' && next === '') {
      addLine(draft, line, markdown);
    } else {
      draft.notes.add(TranslationNote.CODE_BLOCKS_KEPT);
      draft.pieces.push(line);
    }
    draft.pieces.push(ending);
    fence = next;
  }
  return draft;
}

/** A translated cue may not open a new block or fake a timing line. */
function cueEscape(newline: string): (value: string) => string {
  return (value) =>
    value
      .split(/[\r\n]+/u)
      .filter((line) => line.trim() !== '')
      .join(newline)
      .replaceAll(TIMING_ARROW, '→');
}

/** Numbers, identifiers, timings, NOTE and STYLE blocks stay; only cue text is a unit. */
function draftSubtitles(text: string): Draft {
  const draft: Draft = { units: [], pieces: [], notes: new Set() };
  const all = lines(text);
  const newline = all[0]?.[1] === '\r\n' ? '\r\n' : '\n';
  let timed = false;
  let inCue = false;
  let cue: string[] = [];
  let ending = '';
  const flush = (): void => {
    if (cue.length > 0) {
      addUnit(draft, cue.join(newline), cueEscape(newline));
      draft.pieces.push(ending);
      cue = [];
    }
  };
  for (const [line, lineEnding] of all) {
    if (inCue && line.trim() !== '') {
      cue.push(line);
      ending = lineEnding;
      continue;
    }
    flush();
    inCue = line.includes(TIMING_ARROW);
    timed ||= inCue;
    draft.pieces.push(line, lineEnding);
  }
  flush();
  if (!timed) {
    throw TranslationError.corrupt();
  }
  return draft;
}

export function openText(bytes: Buffer, format: FileFormat, maxLines: number): OpenedDocument {
  const encoding = detect(bytes);
  const text = decode(bytes, encoding);
  assertLineCount(text, maxLines);
  const subtitles = format === FileFormat.SRT || format === FileFormat.VTT;
  const draft = subtitles ? draftSubtitles(text) : draftText(text, format === FileFormat.MD);
  return {
    units: draft.units,
    notes: [...draft.notes],
    texts: (translations) => translations.map((parts) => parts.join('')),
    write: (translations) => {
      const out = draft.pieces.map((piece) => {
        if (typeof piece === 'string') {
          return piece;
        }
        const next = translations.at(piece.unit)?.at(0) ?? '';
        const before = draft.units.at(piece.unit)?.parts.at(0) ?? '';
        return next === before ? before : piece.escape(next);
      });
      return Promise.resolve(encode(out.join(''), encoding));
    },
  };
}
