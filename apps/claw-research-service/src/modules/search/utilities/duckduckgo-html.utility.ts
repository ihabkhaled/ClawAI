import {
  DDG_ANCHOR_CLOSE_RE,
  DDG_ANCHOR_OPEN_RE,
  DDG_HREF_RE,
  DDG_RESULT_CLASS_RE,
  DDG_SNIPPET_CLASS_RE,
} from '../constants/duckduckgo-html.constants';
import { execFrom } from '../../../common/utilities/exec-from.utility';
import type {
  DuckDuckGoMatch,
  DuckDuckGoResultParts,
  DuckDuckGoScanMemo,
  DuckDuckGoTail,
} from '../types/duckduckgo-html.types';

/**
 * The results of a DuckDuckGo HTML page, read exactly as the old single pattern read them
 * (`gi`): `<a[^>]*class="result__a"[^>]*href="(url)"[^>]*>(title)</a>`, then anything, then
 * `<a[^>]*class="result__snippet"[^>]*>(snippet)</a>`. That pattern was cubic: 64 KB of result
 * links with no snippet after them held the thread for 52 s (2026-11-29). These scans only move
 * forward. Lazy, so a caller that has enough results stops the work.
 */
export function* duckDuckGoResults(
  html: string,
): Generator<DuckDuckGoResultParts, void, undefined> {
  const memo: DuckDuckGoScanMemo = { tailFailsFrom: Number.POSITIVE_INFINITY };
  let anchor = execFrom(html, DDG_ANCHOR_OPEN_RE, 0);
  while (anchor !== null) {
    const tagEnd = html.indexOf('>', anchor.index + anchor[0].length);
    // Every later link ends after this `>`, and nothing complete follows from there.
    if (tagEnd === -1 || tagEnd >= memo.tailFailsFrom) {
      return;
    }
    const found = resultAt(html, anchor.index, tagEnd, memo);
    if (found !== null) {
      yield found.parts;
    }
    // An `<a` inside a tag that held no result fails the same way: go past the tag's `>`.
    anchor = execFrom(html, DDG_ANCHOR_OPEN_RE, found === null ? tagEnd + 1 : found.end);
  }
}

/** The result whose link starts at `start`, an `<a` tag whose first `>` is `tagEnd`; else null. */
function resultAt(
  html: string,
  start: number,
  tagEnd: number,
  memo: DuckDuckGoScanMemo,
): DuckDuckGoMatch | null {
  const tag = html.slice(start, tagEnd);
  const resultClass = execFrom(tag, DDG_RESULT_CLASS_RE, 2);
  if (resultClass === null) {
    return null;
  }
  const urlStarts = urlStartsFrom(tag, resultClass.index + resultClass[0].length).map(
    (at) => start + at,
  );
  const last = urlStarts.at(-1);
  if (last === undefined) {
    return null;
  }
  // The pattern tries the last href first, and only its quoted value can run past `tagEnd`.
  const lastUrlEnd = html.indexOf('"', last);
  if (lastUrlEnd > last) {
    const linkEnd = html.indexOf('>', lastUrlEnd + 1);
    const tail = linkEnd === -1 ? null : tailAt(html, linkEnd, memo);
    if (tail !== null) {
      return toMatch(html, last, lastUrlEnd, linkEnd, tail);
    }
  }
  // Every earlier href ends before `tagEnd`, so they share one title and snippet search.
  const earlier = lastNonEmptyUrlStart(html, urlStarts);
  const tail = earlier === -1 ? null : tailAt(html, tagEnd, memo);
  return tail === null ? null : toMatch(html, earlier, html.indexOf('"', earlier), tagEnd, tail);
}

/** Where each `href="` value at or after `from` in `tag` starts. */
function urlStartsFrom(tag: string, from: number): number[] {
  const starts: number[] = [];
  for (const href of tag.matchAll(DDG_HREF_RE)) {
    if (href.index >= from) {
      starts.push(href.index + href[0].length);
    }
  }
  return starts;
}

/** The last of `urlStarts` but the final one whose value is not empty, or -1. */
function lastNonEmptyUrlStart(html: string, urlStarts: readonly number[]): number {
  for (let index = urlStarts.length - 2; index >= 0; index -= 1) {
    const at = urlStarts.at(index);
    if (at !== undefined && html.charAt(at) !== '"') {
      return at;
    }
  }
  return -1;
}

/** The title and snippet after a link ending at `linkEnd`. A miss is remembered for good. */
function tailAt(html: string, linkEnd: number, memo: DuckDuckGoScanMemo): DuckDuckGoTail | null {
  if (linkEnd >= memo.tailFailsFrom) {
    return null;
  }
  const tail = findTail(html, linkEnd);
  if (tail === null) {
    // A link that ends later finds no more after it, so it would fail too.
    memo.tailFailsFrom = linkEnd;
  }
  return tail;
}

function findTail(html: string, linkEnd: number): DuckDuckGoTail | null {
  const titleClose = execFrom(html, DDG_ANCHOR_CLOSE_RE, linkEnd + 1);
  if (titleClose === null) {
    return null;
  }
  const snippetTagEnd = snippetTagEndFrom(html, titleClose.index + titleClose[0].length);
  const snippetClose =
    snippetTagEnd === -1 ? null : execFrom(html, DDG_ANCHOR_CLOSE_RE, snippetTagEnd + 1);
  if (snippetClose === null) {
    return null;
  }
  return {
    titleEnd: titleClose.index,
    snippetStart: snippetTagEnd + 1,
    snippetEnd: snippetClose.index,
    end: snippetClose.index + snippetClose[0].length,
  };
}

/** The `>` of the first `<a …class="result__snippet"…>` at or after `from`, or -1. */
function snippetTagEndFrom(html: string, from: number): number {
  let anchor = execFrom(html, DDG_ANCHOR_OPEN_RE, from);
  while (anchor !== null) {
    const nameEnd = anchor.index + anchor[0].length;
    const tagEnd = html.indexOf('>', nameEnd);
    if (tagEnd === -1) {
      return -1;
    }
    if (execFrom(html.slice(nameEnd, tagEnd), DDG_SNIPPET_CLASS_RE, 0) !== null) {
      return tagEnd;
    }
    anchor = execFrom(html, DDG_ANCHOR_OPEN_RE, tagEnd + 1);
  }
  return -1;
}

function toMatch(
  html: string,
  urlStart: number,
  urlEnd: number,
  linkEnd: number,
  tail: DuckDuckGoTail,
): DuckDuckGoMatch {
  return {
    parts: {
      url: html.slice(urlStart, urlEnd),
      title: html.slice(linkEnd + 1, tail.titleEnd),
      snippet: html.slice(tail.snippetStart, tail.snippetEnd),
    },
    end: tail.end,
  };
}
