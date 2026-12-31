import {
  LIVE_MARKDOWN_FENCE_PATTERN,
  LIVE_MARKDOWN_LIST_CONTINUATION_PATTERN,
  LIVE_MARKDOWN_LIST_MARKER_PATTERN,
} from '@/constants/answer-body.constants';
import type {
  LiveMarkdownBlock,
  LiveMarkdownParts,
  LiveMarkdownScan,
} from '@/types/answer-body.types';

function emptyScan(): LiveMarkdownScan {
  return {
    fence: null,
    openDetails: 0,
    openPre: 0,
    openTables: 0,
    openComments: 0,
    hasList: false,
  };
}

function countOf(line: string, needle: string): number {
  let count = 0;
  for (let at = line.indexOf(needle); at !== -1; at = line.indexOf(needle, at + needle.length)) {
    count += 1;
  }
  return count;
}

function nextDepth(depth: number, line: string, open: string, close: string): number {
  return Math.max(0, depth + countOf(line, open) - countOf(line, close));
}

/** The fence a line opens or keeps open: the same character, at least as long, closes it. */
function nextFence(fence: string | null, line: string): string | null {
  const body = line.trimStart().replace(LIVE_MARKDOWN_LIST_MARKER_PATTERN, '');
  const marker = LIVE_MARKDOWN_FENCE_PATTERN.exec(body)?.[1];
  if (marker === undefined) {
    return fence;
  }
  const rest = body.slice(marker.length);
  if (fence === null) {
    // A backtick fence whose info string has a backtick is inline code, not a fence.
    return marker.startsWith('`') && rest.includes('`') ? null : marker;
  }
  return marker.startsWith(fence) && rest.trim().length === 0 ? null : fence;
}

function scanLine(scan: LiveMarkdownScan, line: string): void {
  const wasFenced = scan.fence !== null;
  scan.fence = nextFence(scan.fence, line);
  if (wasFenced || scan.fence !== null) {
    return;
  }
  const lower = line.toLowerCase();
  scan.openDetails = nextDepth(scan.openDetails, lower, '<details', '</details>');
  scan.openPre = nextDepth(scan.openPre, lower, '<pre', '</pre>');
  scan.openTables = nextDepth(scan.openTables, lower, '<table', '</table>');
  scan.openComments = nextDepth(scan.openComments, lower, '<!--', '-->');
  scan.hasList ||= LIVE_MARKDOWN_LIST_MARKER_PATTERN.test(line.trimStart());
}

/** Whether a blank line here ends a block: nothing that spans blank lines is still open. */
function isClosed(scan: LiveMarkdownScan): boolean {
  return (
    scan.fence === null &&
    scan.openDetails === 0 &&
    scan.openPre === 0 &&
    scan.openTables === 0 &&
    scan.openComments === 0
  );
}

/** An indented line, or another list item, belongs to the block before the blank line. */
function continuesBlock(scan: LiveMarkdownScan, line: string): boolean {
  if (line.startsWith(' ') || line.startsWith('\t')) {
    return true;
  }
  return scan.hasList && LIVE_MARKDOWN_LIST_CONTINUATION_PATTERN.test(line);
}

/**
 * Splits a streaming markdown answer at blank lines into finished blocks and the block still being
 * written, so each finished block is parsed once. One pass, no backtracking; a fence, an HTML block,
 * a list or an indented continuation is never cut.
 */
export function splitLiveMarkdown(content: string): LiveMarkdownParts {
  const settled: LiveMarkdownBlock[] = [];
  let scan = emptyScan();
  let blockStart = 0;
  let blankAt: number | null = null;
  let offset = 0;
  for (const line of content.split('\n')) {
    const lineStart = offset;
    offset += line.length + 1;
    if (line.trim().length === 0) {
      if (blankAt === null && lineStart > blockStart && isClosed(scan)) {
        blankAt = lineStart;
      }
      continue;
    }
    if (blankAt !== null && !continuesBlock(scan, line)) {
      settled.push({ key: String(blockStart), text: content.slice(blockStart, blankAt).trimEnd() });
      blockStart = lineStart;
      scan = emptyScan();
    }
    blankAt = null;
    scanLine(scan, line);
  }
  return { settled, tail: content.slice(blockStart) };
}
