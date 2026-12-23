import { BlockKind, InlineKind } from '../../file-generation/enums/document-node.enum';
import type {
  DocumentBlock,
  InlineNode,
} from '../../file-generation/types/markdown-document.types';
import {
  documentMeta,
  isRightToLeft,
  parseMarkdownDocument,
  rtlLanguage,
} from '../../file-generation/utilities/markdown-document.utility';
import type { TextDocument } from '../types/niche.types';
import { cleanText, isRtlLanguage } from './text.utility';

function plainContent(text: string): InlineNode[] {
  const marks = { bold: false, italic: false, code: false, strike: false };
  return [{ kind: InlineKind.TEXT, text, marks }];
}

/** Text nobody marked up: every line is a paragraph, and `#` and `*` are characters. */
function plainBlocks(text: string): DocumentBlock[] {
  return text
    .split('\n')
    .map((line) => ({ kind: BlockKind.PARAGRAPH, content: plainContent(line) }));
}

export function plainDocument(text: string, title?: string, language = 'und'): TextDocument {
  const body = cleanText(text);
  const heading: DocumentBlock[] = title
    ? [{ kind: BlockKind.HEADING, level: 1, content: plainContent(cleanText(title)) }]
    : [];
  return {
    rtl: isRtlLanguage(language) || isRightToLeft(body),
    blocks: [...heading, ...plainBlocks(body)],
    isSpaced: false,
  };
}

export function markdownDocument(markdown: string): TextDocument {
  const blocks = parseMarkdownDocument(cleanText(markdown));
  return { rtl: documentMeta(blocks, null).rtl, blocks, isSpaced: true };
}

/** The language a book in this text is tagged with; `und` when its letters do not tell. */
export function textLanguage(text: string): string {
  return rtlLanguage(text) ?? documentMeta(plainBlocks(text), null).language ?? 'und';
}
