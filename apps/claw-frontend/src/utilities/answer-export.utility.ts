import {
  ANSWER_FILENAME_TRAILING_CHARS,
  ANSWER_TITLE_MAX_CHARS,
} from '@/constants/answer-export.constants';
import {
  MARKDOWN_BULLET_MARKER,
  MARKDOWN_IMAGE_SHAPE,
  MARKDOWN_LINK_SHAPE,
  MARKDOWN_QUOTE_MARKER,
  PLAIN_TEXT_TABLE_PIPE,
} from '@/constants/markdown-scan.constants';
import { replaceLineMarkers } from '@/utilities/markdown-line-marker.utility';
import { replaceMarkdownLinks } from '@/utilities/markdown-link-scan.utility';
import { skipWhitespace } from '@/utilities/text-scan.utility';

/** A short title for the filename: the first heading, else the first line. */
export function answerTitle(markdown: string): string {
  const lines = markdown
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const heading = lines.find((line) => /^#{1,6}\s/u.test(line));
  const raw = (heading ?? lines[0] ?? 'answer').replace(/^#{1,6}\s+/u, '');
  const plain = markdownToPlainText(raw).trim();
  return (plain.length > 0 ? plain : 'answer').slice(0, ANSWER_TITLE_MAX_CHARS);
}

/** A filename-safe version of a title, without an extension. */
export function safeFileBase(title: string): string {
  // Control characters go first: they are invisible in a filename and some
  // file systems refuse them.
  const printable = Array.from(title)
    .map((char) => (char.charCodeAt(0) < 32 ? ' ' : char))
    .join('');
  const base = trimFilenameEnd(
    printable
      .replaceAll(/[\\/:*?"<>|\r\n\t]/gu, ' ')
      .replaceAll(/\s+/gu, ' ')
      .trim(),
  );
  return base.length > 0 ? base : 'answer';
}

function trimFilenameEnd(base: string): string {
  let end = base.length;
  while (end > 0 && ANSWER_FILENAME_TRAILING_CHARS.includes(base.charAt(end - 1))) {
    end -= 1;
  }
  return base.slice(0, end);
}

/**
 * Every table pipe with the spaces around it becomes two spaces, as the
 * pattern "spaces, pipe, spaces" did: a run of spaces that reaches no pipe is
 * skipped whole instead of being retried from each of its spaces.
 */
function replaceTablePipes(text: string): string {
  let output = '';
  let copiedUpTo = 0;
  let index = 0;
  while (index < text.length) {
    const pipeAt = skipWhitespace(text, index);
    if (text.charAt(pipeAt) === '|') {
      const end = skipWhitespace(text, pipeAt + 1);
      output += text.slice(copiedUpTo, index) + PLAIN_TEXT_TABLE_PIPE;
      copiedUpTo = end;
      index = end;
    } else {
      index = pipeAt + 1;
    }
  }
  return output + text.slice(copiedUpTo);
}

/**
 * Markdown to readable plain text: headings, emphasis, links, images, code
 * fences and table pipes are reduced to their words, lists keep a bullet.
 *
 * Images, links, bullets, quotes and pipes are linear scans (2026-11-29): their
 * regexes re-read the answer from every `[` or every blank line, so the txt
 * export of a hostile 200,000-character answer froze the tab for 14 to 23 s.
 */
export function markdownToPlainText(markdown: string): string {
  // Table separator rows (|---|:--:|) are dropped line by line: a single
  // regex for them needs nested quantifiers, which can backtrack for ages.
  const withoutSeparators = markdown
    .split('\n')
    .filter((line) => !(line.includes('---') && /^[\s|:-]+$/u.test(line)))
    .join('\n');
  const withoutFences = withoutSeparators.replaceAll(/```[a-zA-Z0-9]*\n?/gu, '');
  const withoutImages = replaceMarkdownLinks(withoutFences, MARKDOWN_IMAGE_SHAPE, (alt) => alt);
  const withoutLinks = replaceMarkdownLinks(
    withoutImages,
    MARKDOWN_LINK_SHAPE,
    (label, url) => `${label} (${url})`,
  );
  const withoutEmphasis = withoutLinks
    .replaceAll(/^#{1,6}\s+/gmu, '')
    .replaceAll(/(\*\*|__)(.*?)\1/gu, '$2')
    .replaceAll(/(\*|_)(.*?)\1/gu, '$2')
    .replaceAll(/`([^`]+)`/gu, '$1');
  const withoutMarkers = replaceLineMarkers(
    replaceLineMarkers(withoutEmphasis, MARKDOWN_BULLET_MARKER, '• '),
    MARKDOWN_QUOTE_MARKER,
    '',
  );
  return replaceTablePipes(withoutMarkers)
    .replaceAll(/\n{3,}/gu, '\n\n')
    .trim();
}

/** Saves text as a file on the user's device. */
export function saveTextFile(filename: string, text: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
