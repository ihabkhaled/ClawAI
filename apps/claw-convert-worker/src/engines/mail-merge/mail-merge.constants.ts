import { FileFormat } from '@claw/shared-types';

export const TEMPLATE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.DOCX,
  FileFormat.TXT,
  FileFormat.MD,
  FileFormat.HTML,
]);

export const TABLE_FORMATS: ReadonlySet<FileFormat> = new Set([
  FileFormat.CSV,
  FileFormat.TSV,
  FileFormat.XLSX,
  FileFormat.JSON,
]);

/** `{{ Name }}` or a typed Word merge mark `«Name»`. Bounded, so it cannot backtrack. */
export const PLACEHOLDER_PATTERN = /\{\{([^{}\n]{1,80})\}\}|«([^«»\n]{1,80})»/gu;

/** Tokens use private-use characters, which are stripped from templates and values alike. */
export const TOKEN_OPEN = '\uE000';
export const TOKEN_CLOSE = '\uE001';
export const TOKEN_PATTERN = /\uE000(\d{1,4})\uE001/gu;
export const TOKEN_CHARS = /[\uE000\uE001]/gu;

/** Characters XML 1.0 cannot carry. */
export const XML_INVALID_CHARS =
  // oxlint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Surrogate}/gu;

export const PAGE_BREAKS: ReadonlyMap<FileFormat, string> = new Map([
  [FileFormat.TXT, '\n\f\n'],
  [FileFormat.MD, '\n\n---\n\n'],
  [FileFormat.HTML, '<div style="page-break-after:always"></div>\n'],
]);

export const DOCUMENT_PART = 'word/document.xml';
export const SETTINGS_PART = 'word/settings.xml';
export const SETTINGS_RELS_PART = 'word/_rels/settings.xml.rels';

export const NAME_MAX_CHARS = 60;
// invariant(wire): names in one error message, whose text length the reply schema bounds
export const LISTED_FIELDS_MAX = 10;
export const OUTPUT_BASE_NAME = 'merged';

export const PARAGRAPHS: ReadonlySet<string> = new Set(['p']);
/** Markers that must be unique in a document, so copies cannot carry them. */
export const PER_COPY_UNIQUE = [
  'bookmarkStart',
  'bookmarkEnd',
  'commentRangeStart',
  'commentRangeEnd',
  'commentReference',
];
export const DRAWING_ID = /(<(?:wp:docPr|pic:cNvPr)\b[^<>]*?\sid=")\d+(")/gu;
export const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';

/** A Word merge field code and the name it asks for. */
export const MERGE_FIELD = /^\s*MERGEFIELD\s+(?:"([^"]{1,80})"|([^\s\\"]{1,80}))/iu;

/** Word fields that choose rows or text by rule: their saved result is right for one row at most. */
export const RULE_FIELD = /^\s*(?:NEXT|NEXTIF|SKIPIF)\b/iu;

/** How a browser reads a tag: its name, then one attribute at a time with its quoted value. */
export const TAG_NAME = /<\/?[A-Za-z][^\s/>]*/uy;
export const TAG_ATTRIBUTE =
  // oxlint-disable-next-line security/detect-unsafe-regex -- sticky, no nested loop: one attribute per match, linear
  /[\s/]*=?[^\s/=>]*(?:\s*=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\s"'>][^\s>]*)?)?/uy;
export const COMMENT_END = /--!?>/gu;
/** Elements whose content is not markup, up to their own end tag. */
export const RAW_END =
  /<\/(script|style|iframe|xmp|noembed|noframes|plaintext|title|textarea)(?=[\s/>])/giu;
export const RAW_ELEMENTS: ReadonlySet<string> = new Set([
  'script',
  'style',
  'iframe',
  'xmp',
  'noembed',
  'noframes',
  'plaintext',
]);
export const RAW_TEXT_ELEMENTS: ReadonlySet<string> = new Set(['title', 'textarea']);
export const FIELD_MARK = /\{\{|«/u;
