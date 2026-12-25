import type { Document, Element } from '@xmldom/xmldom';

import type { OfficePackage } from '../types/office-edit.types';

/** What one style, with its parents, says about a paragraph or a run. */
export type WordStyle = {
  name: string;
  outline?: number;
  numId?: string;
  level?: number;
  bold?: boolean;
  italic?: boolean;
};

export type ListKind = { tag: 'ol' | 'ul'; type: string; start: number };

export type Picture = { name: string; mime: string; bytes: Buffer };

/** Relationships of one part: what a picture or a link id points to. */
export type PartLinks = { parts: ReadonlyMap<string, string>; urls: ReadonlyMap<string, string> };

export type WordSource = {
  pack: OfficePackage;
  document: Document;
  styles: ReadonlyMap<string, WordStyle>;
  /** Keyed `numId:level`. */
  lists: ReadonlyMap<string, ListKind>;
  notes: ReadonlyMap<string, Element>;
};

/** The state of one reading. `links` and `after` change with the part and paragraph being read. */
export type Reading = {
  source: WordSource;
  isRtl: boolean;
  links: PartLinks;
  /** Of the footnotes and the endnotes, read once. */
  noteLinks: Map<string, PartLinks>;
  /** Text boxes met inside a paragraph; they follow it. */
  after: string[];
  /** Footnotes met since the last top-level block. */
  footnotes: string[];
  /** The number each note got where it was first met: it is written there, and only there. */
  noteNumbers: Map<Element, number>;
  headingCount: number;
  /** The last number of each list, keyed `numId:level`. */
  counters: Map<string, number>;
  /** Keyed by the part in the Word file, so a repeated picture is stored once. */
  pictures: Map<string, Picture>;
  hasLostPicture: boolean;
};

export type Heading = { level: number; id: string; html: string };

export type Block = { html: string; heading?: Heading; footnotes?: string };

export type ListItem = { key: string; level: number; kind: ListKind };

export type ParagraphParts = { block: Block; item: ListItem | null };

export type Cell = { html: string; column: number; span: number; isJoined: boolean };

export type ListWriter = { add: (item: ListItem, html: string) => void; end: () => string };

export type Chapter = { title: string; html: string; sections: readonly Heading[] };

export type Book = {
  title: string;
  author: string;
  language: string;
  isRtl: boolean;
  chapters: readonly Chapter[];
  pictures: readonly Picture[];
  hasLostPicture: boolean;
};
