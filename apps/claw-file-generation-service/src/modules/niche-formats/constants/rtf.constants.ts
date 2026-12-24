import { TableAlign } from '../../file-generation/enums/document-node.enum';

// invariant(unit): RTF measures in twentieths of a point; these are the page's own proportions.
export const RTF_INDENT = 400;
export const RTF_PARAGRAPH_GAP = 120;
/** An A4 page less its margins of 1134 on each side. */
export const RTF_TEXT_WIDTH = 9638;
export const RTF_CELL_ALIGN: Readonly<Record<TableAlign, string>> = {
  [TableAlign.NONE]: '',
  [TableAlign.LEFT]: String.raw`\ql`,
  [TableAlign.CENTER]: String.raw`\qc`,
  [TableAlign.RIGHT]: String.raw`\qr`,
};
export const RTF_HEADER =
  String.raw`{\rtf1\ansi\ansicpg1252\uc1\deff0{\fonttbl{\f0 Noto Sans;}{\f1\fmodern Courier New;}}` +
  String.raw`{\colortbl;\red5\green99\blue193;}\paperw11906\paperh16838\margl1134\margr1134\margt1134\margb1134\fs24`;
