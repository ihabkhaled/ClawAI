import { FileErrorCode } from '@claw/shared-types';

import { LimitUnit } from '../../../common/enums';
import { isRightToLeft } from '../../file-generation/utilities/markdown-document.utility';
import {
  TEX_ESCAPES,
  TEX_LTR_PHRASE,
  TEX_MATH_COMMANDS,
  TEX_MATH_ENVIRONMENTS,
  TEX_RTL_PHRASE,
  TEX_SCRIPT_FONTS,
} from '../constants/tex.constants';
import { NicheNote, NicheReason, TexBlockKind } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { NicheBuild, TexSpec } from '../types/niche.types';
import { assertCount, cleanText, isRtlLanguage } from './text.utility';

export function escapeTex(value: string): string {
  return cleanText(value).replaceAll(/[\\{}$&#%_^~]/gu, (char) => TEX_ESCAPES.get(char) ?? char);
}

/**
 * Text of a document read in one direction. TeX does not find a phrase of the other direction by
 * itself: it would set "Open Source" in Arabic text as "Source Open".
 */
function prose(value: string, rtl: boolean): string {
  const [phrase, command] = rtl
    ? [TEX_LTR_PHRASE, String.raw`\LRE`]
    : [TEX_RTL_PHRASE, String.raw`\RLE`];
  let out = '';
  let at = 0;
  for (const match of value.matchAll(phrase)) {
    out += `${escapeTex(value.slice(at, match.index))}${command}{${escapeTex(match[0])}}`;
    at = match.index + match[0].length;
  }
  return out + escapeTex(value.slice(at));
}

function refuse(): never {
  throw new NicheError(FileErrorCode.REFUSED_UNSAFE, { reason: NicheReason.BANNED_COMMAND });
}

function checkBalance(math: string): void {
  let depth = 0;
  for (const token of math.match(/\\[\s\S]|[{}]/gu) ?? []) {
    depth += (token === '{' ? 1 : 0) - (token === '}' ? 1 : 0);
    if (depth < 0) {
      break;
    }
  }
  const open: string[] = [];
  for (const [, kind, name = ''] of math.matchAll(/\\(begin|end)\s*\{([^{}]*)\}/gu)) {
    if (!TEX_MATH_ENVIRONMENTS.has(name)) {
      refuse();
    }
    if (kind === 'begin') {
      open.push(name);
    } else if (open.pop() !== name) {
      throw NicheError.failed(NicheReason.UNBALANCED);
    }
  }
  if (depth !== 0 || open.length > 0) {
    throw NicheError.failed(NicheReason.UNBALANCED);
  }
}

/** Model-written math is the one raw part, so only listed commands pass. */
export function checkMath(math: string): string {
  const text = cleanText(math).trim();
  // `^^` spells any character, `$` leaves math mode, `%` hides the rest of the line.
  if (/\^\^|[$%#]|\n[ \t]*\n/u.test(text)) {
    refuse();
  }
  for (const [, name = ''] of text.matchAll(/\\([A-Za-z]+|[\s\S])/gu)) {
    if (/^[A-Za-z]/u.test(name) ? !TEX_MATH_COMMANDS.has(name) : !'\\,;:!{}| '.includes(name)) {
      refuse();
    }
  }
  // `\begin` must be followed by a brace group this check can see.
  const environments = text.match(/\\(?:begin|end)(?![A-Za-z])/gu)?.length ?? 0;
  if (environments !== (text.match(/\\(?:begin|end)\s*\{[^{}]*\}/gu)?.length ?? 0)) {
    refuse();
  }
  checkBalance(text);
  return text;
}

function block(item: TexSpec['blocks'][number], rtl: boolean): string {
  switch (item.kind) {
    case TexBlockKind.HEADING:
      return `\\section{${prose(item.text, rtl)}}`;
    case TexBlockKind.PARAGRAPH:
      return prose(item.text, rtl);
    case TexBlockKind.EQUATION:
      return `\\[\n${checkMath(item.math)}\n\\]`;
    case TexBlockKind.LIST: {
      // `{}` stops an item that starts with "[" from being read as the item label.
      const items = item.items.map((entry) => `\\item{} ${prose(entry, rtl)}`).join('\n');
      return `\\begin{itemize}\n${items}\n\\end{itemize}`;
    }
  }
}

/** The first listed font the reader's TeX has; the default font draws none of these letters. */
function fontLines(text: string): string[] {
  const needed = TEX_SCRIPT_FONTS.find(({ letters }) => letters.test(text));
  if (needed === undefined) {
    return [];
  }
  const { fonts, options, breaks } = needed;
  const missing = `\\typeout{Install one of these fonts: ${fonts.join(', ')}}`;
  const choice = fonts.reduceRight(
    (otherwise, font) =>
      `\\IfFontExistsTF{${font}}{\\setmainfont${options}{${font}}}{%\n${otherwise}}`,
    missing,
  );
  const lineBreaks = [
    String.raw`\ifdefined\XeTeXlinebreaklocale`,
    `\\XeTeXlinebreaklocale "${breaks ?? ''}"`,
    String.raw`\XeTeXlinebreakskip=0pt plus 1pt`,
    String.raw`\fi`,
  ];
  return [choice, ...(breaks === undefined ? [] : lineBreaks)];
}

function documentText(spec: TexSpec): string {
  const texts = spec.blocks.flatMap((item) => {
    switch (item.kind) {
      case TexBlockKind.LIST:
        return item.items;
      case TexBlockKind.EQUATION:
        return [];
      default:
        return [item.text];
    }
  });
  return [spec.title ?? '', spec.author ?? '', ...texts].join('\n');
}

function preamble(spec: TexSpec, text: string, rtl: boolean): string[] {
  const isMixed = rtl || text.search(TEX_RTL_PHRASE) !== -1;
  // The bidi package draws with XeTeX only.
  const programs = isMixed ? 'XeLaTeX' : 'XeLaTeX or LuaLaTeX';
  const lines = [
    `% Compile with ${programs}. This source was not compiled by ClawAI.`,
    String.raw`\documentclass{article}`,
    String.raw`\usepackage{amsmath,amssymb}`,
    String.raw`\usepackage{fontspec}`,
    ...fontLines(text),
  ];
  if (isMixed) {
    lines.push(String.raw`\usepackage{bidi}`);
  }
  if (spec.title !== undefined) {
    lines.push(`\\title{${prose(spec.title, rtl)}}`);
    lines.push(`\\author{${prose(spec.author ?? '', rtl)}}`, String.raw`\date{}`);
  }
  return lines;
}

export function buildTex(spec: TexSpec, maxChars: number): NicheBuild {
  const text = documentText(spec);
  const rtl = isRtlLanguage(spec.language) || isRightToLeft(text);
  const source = [
    ...preamble(spec, text, rtl),
    String.raw`\begin{document}`,
    ...(rtl ? [String.raw`\setRTL`] : []),
    ...(spec.title === undefined ? [] : [String.raw`\maketitle`]),
    ...spec.blocks.map((item) => `${block(item, rtl)}\n`),
    String.raw`\end{document}`,
    '',
  ].join('\n');
  assertCount(source.length, maxChars, LimitUnit.CHARACTERS);
  return { bytes: Buffer.from(source, 'utf8'), notes: [NicheNote.TEX_NOT_COMPILED] };
}
