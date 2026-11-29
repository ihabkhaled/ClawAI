import type { LineMarkerSpace } from '@/enums/line-marker-space.enum';

/**
 * Which markdown link `replaceMarkdownLinks` looks for. Each field is one part of the regex it
 * replaces, so a call reads the same as the pattern it took the place of (2026-11-29).
 */
export type MarkdownLinkShape = {
  /** `![alt](src)` rather than `[label](url)`. */
  image: boolean;
  /** 0 when the label may be empty (`[^\]]*`), 1 when it may not (`[^\]]+`). */
  labelMin: number;
  /** 0 when the address may be empty (`[^)]*`), 1 when it may not (`[^)]+`). */
  urlMin: number;
  /** A space ends the address too (`[^)\s]+`), and then there is no link. */
  urlStopsAtSpace: boolean;
};

/** A marker at the start of a line; the spaces before it may run over blank lines (`^\s*`). */
export type LineMarkerShape = {
  markers: ReadonlySet<string>;
  space: LineMarkerSpace;
};

/** An ATX heading line (`## Title ##`): its level and its inline text. */
export type MarkdownHeadingLine = {
  level: number;
  text: string;
};
