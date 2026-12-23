import { FileFormat } from '@claw/shared-types';

import type { XmlDialect } from '../types/document-translation.types';

/** invariant(wire): OOXML element names, part paths and the run markers of the wire protocol. */

export const WORD_DIALECT: XmlDialect = {
  localNames: false,
  paragraphs: new Set(['w:p']),
  text: 'w:t',
  run: 'w:r',
  runProps: 'w:rPr',
  paragraphProps: 'w:pPr',
  breakers: new Set([
    'w:br',
    'w:cr',
    'w:tab',
    'w:drawing',
    'w:pict',
    'w:object',
    'w:sym',
    'w:fldChar',
    'w:fldSimple',
    'w:hyperlink',
    'w:footnoteReference',
    'w:endnoteReference',
    'm:oMath',
  ]),
  skip: new Set(['w:del', 'w:moveFrom']),
};

export const DRAWING_DIALECT: XmlDialect = {
  localNames: false,
  paragraphs: new Set(['a:p']),
  text: 'a:t',
  run: 'a:r',
  runProps: 'a:rPr',
  paragraphProps: 'a:pPr',
  breakers: new Set(['a:br', 'a:fld']),
  skip: new Set(['a:fld']),
};

/** Shared strings, inline strings and cell comments; the namespace may or may not be prefixed. */
export const SHEET_DIALECT: XmlDialect = {
  localNames: true,
  paragraphs: new Set(['si', 'is', 'text']),
  text: 't',
  run: 'r',
  runProps: 'rPr',
  paragraphProps: 'pPr',
  breakers: new Set(),
  skip: new Set(['rPh']),
};

/** Relationship types that lead to text, by format: a part's name is only a habit. */
export const TEXT_RELATIONSHIPS: ReadonlyMap<FileFormat, ReadonlyMap<string, XmlDialect>> = new Map(
  [
    [
      FileFormat.DOCX,
      new Map(
        ['officeDocument', 'header', 'footer', 'footnotes', 'endnotes', 'comments'].map((type) => [
          type,
          WORD_DIALECT,
        ]),
      ),
    ],
    [
      FileFormat.PPTX,
      new Map(
        ['slide', 'notesSlide', 'diagramData', 'diagramDrawing'].map((type) => [
          type,
          DRAWING_DIALECT,
        ]),
      ),
    ],
    [
      FileFormat.XLSX,
      new Map([
        ['worksheet', SHEET_DIALECT],
        ['sharedStrings', SHEET_DIALECT],
        ['comments', SHEET_DIALECT],
        ['drawing', DRAWING_DIALECT],
      ]),
    ],
  ],
);
export const ROOT_RELATIONSHIPS = '_rels/.rels';
/** `folder/_rels/name.rels` holds the relationships of `folder/name`. */
// oxlint-disable-next-line security/detect-unsafe-regex -- anchored, one path per input, bounded length
export const RELATIONSHIPS_PART = /^(.*\/)?_rels\/[^/]*\.rels$/u;
export const WORD_MAIN_PART = 'word/document.xml';

export const WORD_PARTS =
  /^word\/(document|header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/u;
export const SLIDE_PARTS =
  /^ppt\/(slides\/slide\d+|notesSlides\/notesSlide\d+|diagrams\/(data|drawing)\d+)\.xml$/u;
export const SHEET_PARTS = /^xl\/(sharedStrings|comments\d*|worksheets\/sheet\d+)\.xml$/u;
export const SHEET_DRAWING_PARTS = /^xl\/drawings\/drawing\d+\.xml$/u;
export const WORKSHEET_PARTS = /^xl\/worksheets\/sheet\d+\.xml$/u;
export const HEADER_NAME_PARTS = /^xl\/(tables\/table|pivotCache\/pivotCacheDefinition)\d*\.xml$/u;
export const HEADER_NAME_ELEMENTS: ReadonlySet<string> = new Set(['tableColumn', 'cacheField']);
export const CHART_PARTS = /^(word|ppt|xl)\/charts\/chart\d*\.xml$/u;
export const MEDIA_PARTS = /^(word|ppt|xl)\/media\//u;
// oxlint-disable-next-line security/detect-unsafe-regex -- anchored, one path per input, bounded length
export const FORMULA_TAG = /<(?:\w+:)?f[ >/]/u;
export const MACRO_PART = /vbaProject\.bin$/u;
export const SIGNATURE_PART = /^_xmlsignatures\//u;
// invariant(security): deeper nesting is not a real Office document, only an attack on the parser.
export const MAX_XML_DEPTH = 256;

/** Schema order: these children of `w:pPr` come after `w:bidi`. */
export const AFTER_BIDI: ReadonlySet<string> = new Set(
  [
    'adjustRightInd',
    'snapToGrid',
    'spacing',
    'ind',
    'contextualSpacing',
    'mirrorIndents',
    'suppressOverlap',
    'jc',
    'textDirection',
    'textAlignment',
    'textboxTightWrap',
    'outlineLvl',
    'divId',
    'cnfStyle',
    'rPr',
    'sectPr',
    'pPrChange',
  ].map((name) => `w:${name}`),
);
/** Schema order: these children of `w:pPr` come after `w:jc`. */
export const AFTER_JC: ReadonlySet<string> = new Set(
  [
    'textDirection',
    'textAlignment',
    'textboxTightWrap',
    'outlineLvl',
    'divId',
    'cnfStyle',
    'rPr',
    'sectPr',
    'pPrChange',
  ].map((name) => `w:${name}`),
);
/** Schema order: these children of `w:tblPr` come before `w:bidiVisual`. */
export const BEFORE_BIDI_VISUAL: ReadonlySet<string> = new Set([
  'w:tblStyle',
  'w:tblpPr',
  'w:tblOverlap',
]);
/** Run marks and the ones that say the same for complex scripts, which follow them. */
export const COMPLEX_TWINS: ReadonlyMap<string, string> = new Map([
  ['w:b', 'w:bCs'],
  ['w:i', 'w:iCs'],
  ['w:sz', 'w:szCs'],
]);
/** Schema order: these children of `w:rPr` come after `w:rtl`. */
export const AFTER_RTL: ReadonlySet<string> = new Set(
  ['cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath', 'rPrChange'].map(
    (name) => `w:${name}`,
  ),
);

export const RTL_LETTERS =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/gu;
export const LETTERS = /\p{L}/gu;
/** Letters Word draws with the complex-script marks of a run. */
export const COMPLEX_LETTERS =
  /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Devanagari}\p{Script=Bengali}\p{Script=Gurmukhi}\p{Script=Gujarati}\p{Script=Tamil}\p{Script=Telugu}\p{Script=Kannada}\p{Script=Malayalam}\p{Script=Sinhala}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** An address says nothing about the language of the sentence it stands in. */
export const LINKS = /(?:https?:\/\/|www\.)\S+/giu;

export const SLIDE_MASTER = 'ppt/slideMasters/slideMaster1.xml';
export const CENTRED_TITLES = /<p:titleStyle>\s*<a:lvl1pPr\b[^>]*\balgn="ctr"/u;
/** A shape or a table of a slide or sheet drawing. */
export const DRAWING_FRAME = /<(?:p:sp|xdr:sp|p:graphicFrame)[ >]/gu;
/** The title and subtitle of an opening slide stand in the middle in every Office theme. */
export const CENTRED_PLACE = /<p:ph\b[^>]*\btype="(?:ctrTitle|subTitle)"/u;
export const TITLE_PLACE = /<p:ph\b[^>]*\btype="title"/u;
export const CENTRED_LEVEL = /<a:lvl1pPr\b[^>]*\balgn="ctr"/u;
export const HAS_LETTER = /\p{L}/u;
// oxlint-disable-next-line security/detect-unsafe-regex -- anchored, one path per input, bounded length
export const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,3}$/u;

export const MARK_OPEN = '⟦';
export const MARK_CLOSE = '⟧';
export const MARKED_PART = /⟦(\d{1,4})⟧([^⟦⟧]*)⟦\/(\d{1,4})⟧/gu;
/** Links, `{placeholders}` and inline code must come back untouched. */
export const PROTECTED_TOKENS = /https?:\/\/[^\s<>()"'⟦⟧]+|\{\{?[\w.]{1,64}\}?\}|`[^`\n]{1,200}`/gu;
export const PROTECTED_TRAILING = '.,;:!?]';

export const MARKDOWN_PREFIX =
  // oxlint-disable-next-line security/detect-unsafe-regex -- anchored, nothing follows the loop, so it never backtracks
  /^\s*(?:(?:#{1,6}[ \t]+|[-*+][ \t]+(?:\[[ xX]\][ \t]+)?|\d{1,9}[.)][ \t]+|>[ \t]?)[ \t]*)*/u;
/** An opening fence: what follows backticks may not hold another one, or it is inline code. */
export const MARKDOWN_FENCE = /^\s*(`{3,}(?=[^`]*$)|~{3,})/u;
/** A closing fence stands alone on its line. */
export const MARKDOWN_FENCE_END = /^\s*(`{3,}|~{3,})\s*$/u;
export const MARKDOWN_CELL_SPLIT = /(?<!\\)\|/u;
export const TIMING_ARROW = '-->';
export const LINE_BREAKS = /(\r\n|\n|\r)/u;
export const BYTE_ORDER_MARK = '\u{FEFF}';

// invariant(wire): auth-service takes at most this many `settledReservationIds` in one ledger line.
export const MAX_HOLDS_PER_LINE = 128;

// invariant(math): unchanged output is only junk when there was enough text to tell.
export const UNCHANGED_MIN_SEGMENTS = 5;
/** invariant(math): extra characters a very short segment may gain on top of the ratio. */
export const LENGTH_SLACK_CHARS = 80;

/** OLE compound file: a password-protected OOXML document or a legacy binary one. */
export const COMPOUND_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0]);

export const XML_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
]);
