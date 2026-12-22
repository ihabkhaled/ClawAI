import { LinkFileFormat } from '@claw/shared-types';

import { LinkSourceKind } from '../../../common/enums/link-source-kind.enum';

export const LINK_FILE_USER_AGENT = 'ClawAI-LinkFile/1.0';

/** The MIME type each target format is stored as. */
export const LINK_FORMAT_MIME: ReadonlyMap<LinkFileFormat, string> = new Map([
  [LinkFileFormat.PNG, 'image/png'],
  [LinkFileFormat.JPG, 'image/jpeg'],
  [LinkFileFormat.WEBP, 'image/webp'],
  [LinkFileFormat.PDF, 'application/pdf'],
  [LinkFileFormat.DOCX, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  [LinkFileFormat.TXT, 'text/plain'],
  [LinkFileFormat.MD, 'text/markdown'],
  [LinkFileFormat.HTML, 'text/html'],
  [LinkFileFormat.CSV, 'text/csv'],
  [LinkFileFormat.JSON, 'application/json'],
  [LinkFileFormat.XLSX, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  [
    LinkFileFormat.PPTX,
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  [LinkFileFormat.ZIP, 'application/zip'],
]);

export const LINK_EXTENSION_BY_MIME: ReadonlyMap<string, string> = new Map([
  ['image/png', '.png'],
  ['image/jpeg', '.jpg'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['image/svg+xml', '.svg'],
  ['image/avif', '.avif'],
  ['image/tiff', '.tiff'],
  ['image/bmp', '.bmp'],
  ['image/heic', '.heic'],
  ['image/heif', '.heif'],
  ['application/pdf', '.pdf'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  ['application/vnd.openxmlformats-officedocument.presentationml.presentation', '.pptx'],
  ['application/rtf', '.rtf'],
  ['text/plain', '.txt'],
  ['text/markdown', '.md'],
  ['text/html', '.html'],
  ['text/csv', '.csv'],
  ['application/json', '.json'],
  ['text/xml', '.xml'],
  ['application/xml', '.xml'],
  ['application/zip', '.zip'],
  ['audio/mpeg', '.mp3'],
  ['audio/wav', '.wav'],
  ['audio/ogg', '.ogg'],
  ['video/mp4', '.mp4'],
  ['video/webm', '.webm'],
]);

export const LINK_TEXT_MIME_TYPES: ReadonlySet<string> = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
  'text/xml',
  'application/xml',
  'text/tab-separated-values',
  'text/x-yaml',
  'text/x-toml',
  'text/x-python',
  'text/javascript',
  'application/typescript',
  'text/x-java-source',
  'text/x-c',
  'text/x-c++',
  'text/x-go',
  'text/x-rust',
  'text/x-ruby',
  'text/x-shellscript',
  'text/x-sql',
  'text/css',
  'text/x-diff',
  'text/x-log',
]);

export const LINK_DOCUMENT_MIME_TYPES: ReadonlySet<string> = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/rtf',
  'text/rtf',
]);

// Comments are removed first, so this needs no repetition over them.
export const LINK_HTML_COMMENT = /<!--[^>]*-->/gu;
/** A page starts with one of these, whatever the server called it. */
export const LINK_HTML_START = /^\s*<(?:!doctype\s+html|html|head|body)\b/iu;
export const LINK_SNIFF_BYTES = 2_048;

export const LINK_DISPOSITION_NAME = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/iu;
export const LINK_DEFAULT_NAME = 'download';
export const LINK_NAME_MAX_CHARS = 100;

// invariant(wire): the most characters read to pick a CSV's separator.
export const LINK_DELIMITER_SAMPLE_CHARS = 10_000;

export const PAGE_READER_BUSY_CODE = 'PAGE_READER_BUSY';

// invariant(security): the HTML parser is only given pages of a bounded shape.
export const LINK_PAGE_MAX_PARSE_CHARS = 4_000_000;
// invariant(security): a page of nested tags must not stall the parser, whatever an admin sets.
export const LINK_PAGE_MAX_TAGS = 60_000;
export const LINK_PAGE_MIN_ARTICLE_CHARS = 200;

export const LINK_IMAGE_TARGETS: ReadonlySet<LinkFileFormat> = new Set([
  LinkFileFormat.PNG,
  LinkFileFormat.JPG,
  LinkFileFormat.WEBP,
]);

export const LINK_TEXT_TARGETS: ReadonlySet<LinkFileFormat> = new Set([
  LinkFileFormat.TXT,
  LinkFileFormat.MD,
]);

/** Formats only the renderer writes, by what it is given to write them from. */
export const LINK_RENDER_TARGETS: ReadonlyMap<LinkSourceKind, readonly LinkFileFormat[]> = new Map([
  [LinkSourceKind.HTML, [LinkFileFormat.PDF, LinkFileFormat.DOCX]],
  [LinkSourceKind.PDF, [LinkFileFormat.DOCX, LinkFileFormat.HTML]],
  [LinkSourceKind.DOCUMENT, [LinkFileFormat.PDF, LinkFileFormat.DOCX, LinkFileFormat.HTML]],
  [LinkSourceKind.TEXT, [LinkFileFormat.PDF, LinkFileFormat.DOCX, LinkFileFormat.HTML]],
]);

/** invariant(unit-conversion): pixels in a megapixel. */
export const PIXELS_PER_MEGAPIXEL = 1_000_000;

// invariant(security): the most memory one page reader may take before it is stopped.
export const LINK_PAGE_WORKER_HEAP_MB = 256;

export const PAGE_TOO_COMPLEX_CODE = 'PAGE_TOO_COMPLEX';

/**
 * The page reader as a worker's program (CommonJS): article detection is superlinear in nesting
 * depth, so it runs off the event loop where a time limit can stop it. Its libraries are handed in
 * as resolved paths.
 */
export const LINK_PAGE_WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads');
const { Readability } = require(workerData.modules.readability);
const { parseHTML } = require(workerData.modules.linkedom);
const TurndownService = require(workerData.modules.turndown);
const read = ({ html, minArticleChars }) => {
  const { document } = parseHTML(html);
  const pageTitle = (document.title || '').trim();
  const article = new Readability(parseHTML(html).document, { charThreshold: minArticleChars }).parse();
  const isArticle = ((article && article.textContent) || '').trim().length >= minArticleChars;
  const source = isArticle ? article.content || '' : (document.body && document.body.innerHTML) || '';
  const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
  turndown.remove(['script', 'style', 'noscript', 'iframe', 'nav', 'form']);
  const markdown = turndown.turndown(source).trim();
  if (markdown.length === 0) return null;
  const articleTitle = isArticle ? (article.title || '').trim() : '';
  return { title: articleTitle === '' ? pageTitle : articleTitle, markdown };
};
let page = null;
try { page = read(workerData); } catch { page = null; }
parentPort.postMessage(page);
`;

/** Separators a CSV may use, the usual one first. */
export const LINK_DELIMITERS = [',', ';', '\t'] as const;

/** Sources whose lines are prose, not code or data. */
export const LINK_PLAIN_MIME_TYPES: ReadonlySet<string> = new Set([
  'text/plain',
  'text/x-log',
  'application/pdf',
  'application/rtf',
  'text/rtf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

/** The slide heading our PPTX reader writes, as it looks once escaped and hard-broken. */
export const LINK_SLIDE_HEADING = /^\\# (Slide \d+)\\?$/gmu;

// invariant(security): the longest link the route reads; a longer one is named as the reason.
export const LINK_MAX_URL_CHARS = 8_192;

/**
 * Text types trusted from the file's extension when the server calls the bytes plain text or gives
 * no type (ADR-315).
 */
export const LINK_TEXT_MIME_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['.csv', 'text/csv'],
  ['.tsv', 'text/tab-separated-values'],
  ['.json', 'application/json'],
  ['.md', 'text/markdown'],
  ['.xml', 'application/xml'],
  ['.yaml', 'text/x-yaml'],
  ['.yml', 'text/x-yaml'],
  ['.toml', 'text/x-toml'],
  ['.py', 'text/x-python'],
  ['.js', 'text/javascript'],
  ['.ts', 'application/typescript'],
  ['.java', 'text/x-java-source'],
  ['.c', 'text/x-c'],
  ['.h', 'text/x-c'],
  ['.cpp', 'text/x-c++'],
  ['.go', 'text/x-go'],
  ['.rs', 'text/x-rust'],
  ['.rb', 'text/x-ruby'],
  ['.sh', 'text/x-shellscript'],
  ['.sql', 'text/x-sql'],
  ['.css', 'text/css'],
  ['.diff', 'text/x-diff'],
  ['.log', 'text/x-log'],
  ['.txt', 'text/plain'],
]);

/** What a server says when it does not know: the extension may then be believed. */
export const LINK_UNTYPED_MIME_TYPES: ReadonlySet<string> = new Set([
  '',
  'text/plain',
  'application/octet-stream',
]);

/** Delivered content with no letter or digit is no content. */
export const LINK_REAL_TEXT = /[\p{L}\p{N}]/u;

export const LINK_STORED_ONLY_TEXT =
  '[Handed back as a file. Its contents were not read or transcribed.]';

/** Quote and list marks a table may sit behind, taken off one kind at a time. */
export const MARKDOWN_QUOTE_MARKS = /^[\s>]+/u;
export const MARKDOWN_LIST_MARK = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/u;

/** A line that could be a pipe table's delimiter row. */
export const MARKDOWN_DELIMITER_CHARS = /^[|:\- \t]+$/u;
