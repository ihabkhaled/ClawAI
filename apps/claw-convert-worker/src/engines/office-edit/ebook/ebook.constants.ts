export const BOOK_BASE_NAME = 'book';
/** Every book must have a title; this one is for a file with none, no heading and no name. */
export const BOOK_TITLE = 'Book';
export const EPUB_MIME = 'application/epub+zip';
export const MIMETYPE_PART = 'mimetype';

/** Parts of a book that must be well-formed XML. */
export const BOOK_XML_PATTERN = /\.(?:xhtml|opf|xml)$/u;

/** `FileJobInfo.notes` code: the client says that some pictures or charts are not in the book. */
export const PICTURES_LEFT_OUT = 'ebookPicturesLeftOut';

/** The level given to a Word title: above every chapter heading. */
export const TITLE_LEVEL = 0;
// invariant(wire): HTML has headings h1 to h6
// invariant(wire): the levels a list of the DOCX format has, 0 to 8
export const LIST_LEVELS = 9;
export const DEEPEST_HEADING = 6;
// invariant(wire): Word has heading levels 1 to 9; outline value 9 (level 10) is body text
export const DEEPEST_WORD_HEADING = 9;
// invariant(unit): Word measures pictures in EMU, 9525 to a CSS pixel
export const EMU_PER_PIXEL = 9525;

/** Style names Word keeps in English in every language of its interface. */
export const HEADING_NAME = /^heading ?([1-9])$/iu;
export const TITLE_NAME = /^title$/iu;
/** The printed table of contents: page numbers mean nothing in a book that reflows. */
export const CONTENTS_NAME = /^toc ?(?:\d|heading)$/iu;

export const LINK_PATTERN = /^(?:https?:\/\/|mailto:)/iu;
// invariant(wire): the longest address Word itself keeps; a longer one is written again at every link to it
export const LINK_MAX_CHARS = 2083;

export const LIST_TYPES: ReadonlyMap<string, string> = new Map([
  ['lowerLetter', 'a'],
  ['upperLetter', 'A'],
  ['lowerRoman', 'i'],
  ['upperRoman', 'I'],
]);

/** Picture types every EPUB reader shows, by their first bytes read as latin1. */
export const PICTURE_TYPES: readonly { extension: string; mime: string; magic: RegExp }[] = [
  { extension: 'png', mime: 'image/png', magic: /^\u0089PNG\r\n/u },
  { extension: 'jpg', mime: 'image/jpeg', magic: /^\u00FF\u00D8\u00FF/u },
  { extension: 'gif', mime: 'image/gif', magic: /^GIF8[79]a/u },
  { extension: 'webp', mime: 'image/webp', magic: /^RIFF[\s\S]{4}WEBP/u },
];

/** Scripts told apart by their letters, with the language assumed when the file names none. */
export const SCRIPT_LANGUAGES: readonly {
  scripts: readonly string[];
  letters: RegExp;
  language: string;
}[] = [
  { scripts: ['Jpan'], letters: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu, language: 'ja' },
  { scripts: ['Hans', 'Hant'], letters: /\p{Script=Han}/gu, language: 'zh' },
  { scripts: ['Kore'], letters: /\p{Script=Hangul}/gu, language: 'ko' },
  { scripts: ['Arab'], letters: /\p{Script=Arabic}/gu, language: 'ar' },
  { scripts: ['Hebr'], letters: /\p{Script=Hebrew}/gu, language: 'he' },
  { scripts: ['Cyrl'], letters: /\p{Script=Cyrillic}/gu, language: 'ru' },
  { scripts: ['Grek'], letters: /\p{Script=Greek}/gu, language: 'el' },
  { scripts: ['Deva'], letters: /\p{Script=Devanagari}/gu, language: 'hi' },
  { scripts: ['Thai'], letters: /\p{Script=Thai}/gu, language: 'th' },
  { scripts: ['Latn'], letters: /\p{Script=Latin}/gu, language: 'und' },
];
export const UNKNOWN_LANGUAGE = 'und';
export const RTL_SCRIPTS: ReadonlySet<string> = new Set(['Arab', 'Hebr']);
export const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}]/u;

export const BOOK_STYLE = `body { line-height: 1.5; margin: 0 5%; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; page-break-after: avoid; }
p { white-space: pre-wrap; }
img { max-width: 100%; height: auto; }
table { border-collapse: collapse; margin: 1em 0; }
td, th { border: 1px solid #999; padding: 0.3em 0.5em; vertical-align: top; }
td p, th p, li p, aside p { margin: 0; }
aside { font-size: 0.9em; margin-top: 1em; }
`;

export const PROPERTIES_PART = 'docProps/core.xml';
export const WORD_PART = 'word/document.xml';
export const STYLES_PART = 'word/styles.xml';

export const XML_HEAD = '<?xml version="1.0" encoding="UTF-8"?>';
export const EPUB_CONTAINER = `${XML_HEAD}<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`;

export const BLOCK_WRAPPERS: ReadonlySet<string> = new Set([
  'sdt',
  'sdtContent',
  'ins',
  'moveTo',
  'customXml',
]);

/** Characters XML cannot hold, even escaped. */
// oxlint-disable-next-line security/detect-unsafe-regex -- one character class, nothing repeated
export const UNPRINTABLE = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;
export const XML_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
]);

/** Wrappers that show their content as it is. What was deleted or moved away is not among them. */
export const INLINE_WRAPPERS: ReadonlySet<string> = new Set(
  'ins moveTo smartTag customXml fldSimple sdt sdtContent dir bdo'.split(' '),
);
