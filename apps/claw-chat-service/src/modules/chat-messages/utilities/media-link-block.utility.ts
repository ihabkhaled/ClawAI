import { MediaLinkOrigin } from '../../../common/enums/media-link-origin.enum';
import {
  LINKED_MEDIA_CAPTIONS_LABEL,
  LINKED_MEDIA_CAPTIONS_UNREAD_LINE,
  LINKED_MEDIA_CLOSING_TAG_DEFANGED,
  LINKED_MEDIA_CLOSING_TAG_PATTERN,
  LINKED_MEDIA_DESCRIPTION_LABEL,
  LINKED_MEDIA_FAILURE_LINE,
  LINKED_MEDIA_FAILURE_REASONS,
  LINKED_MEDIA_FILE_NOTE,
  LINKED_MEDIA_INSTRUCTIONS,
  LINKED_MEDIA_NO_CAPTIONS,
  LINKED_MEDIA_NO_TIMES_LINE,
  LINKED_MEDIA_NO_TRANSCRIPT_LINE,
  LINKED_MEDIA_NOT_WATCHED,
  LINKED_MEDIA_OPENING_TAG_DEFANGED,
  LINKED_MEDIA_OPENING_TAG_PATTERN,
  LINKED_MEDIA_PICTURE_ATTACHED,
  LINKED_MEDIA_PICTURE_NOT_SEEN,
  LINKED_MEDIA_REFUSAL_LINE,
  LINKED_MEDIA_REFUSAL_REASONS,
  LINKED_MEDIA_TAG,
  LINKED_MEDIA_TIMES_ASK,
  LINKED_MEDIA_TRANSCRIPT_REASONS,
  LINKED_MEDIA_TURN_LANGUAGE_LINK_ONLY,
  LINKED_MEDIA_TURN_LANGUAGE_WORDS,
  LINKED_MEDIA_TURN_WORDS_MAX_CHARS,
  LINKED_MEDIA_WATCHED,
  MEDIA_LINK_BLOCK_MIN_CAPTION_CHARS,
  MEDIA_LINK_CUES_PER_PARAGRAPH,
  SEARCHED_VIDEOS_NOTE,
  WRITTEN_WEB_ADDRESS_PATTERN,
} from '../constants/media-link.constants';
import type { StoredMediaLink } from '../types/media-link-turn.types';
import { mediaLinkAddress, mediaLinkSiteName } from './media-link.utility';
import { fitTextsByRelevance } from './relevant-chunks.utility';
import {
  defangFenceTags,
  defangWebSourceTags,
  fenceUntrusted,
  sanitizeFenceAttribute,
  sanitizeUntrustedText,
  sanitizeWebSourceUrl,
} from './untrusted-fence.utility';
import { formatVideoClock } from './video-context.utility';

/** A stranger's text that can neither close the fence it is in nor forge another one. */
function defangLinkedText(text: string): string {
  return defangFenceTags(defangWebSourceTags(sanitizeUntrustedText(text)), [
    [LINKED_MEDIA_CLOSING_TAG_PATTERN, LINKED_MEDIA_CLOSING_TAG_DEFANGED],
    [LINKED_MEDIA_OPENING_TAG_PATTERN, LINKED_MEDIA_OPENING_TAG_DEFANGED],
  ]);
}

function oneLine(text: string): string {
  return defangLinkedText(text)
    .replaceAll(/[\r\n]+/gu, ' ')
    .trim();
}

/** The caption lines in paragraphs, so a relevance fit keeps whole moments with their times. */
function captionText(link: StoredMediaLink): string {
  const lines = link.transcript.map(
    (cue) => `[${formatVideoClock(cue.startMs)}] ${oneLine(cue.text)}`,
  );
  const paragraphs: string[] = [];
  for (let index = 0; index < lines.length; index += MEDIA_LINK_CUES_PER_PARAGRAPH) {
    paragraphs.push(lines.slice(index, index + MEDIA_LINK_CUES_PER_PARAGRAPH).join('\n'));
  }
  return paragraphs.join('\n\n');
}

function headerLines(link: StoredMediaLink): string[] {
  return [
    `Title: ${oneLine(link.title)}`,
    `Platform: ${oneLine(mediaLinkSiteName(mediaLinkAddress(link)))}`,
    ...(link.uploader === null ? [] : [`Uploader: ${oneLine(link.uploader)}`]),
    ...(link.durationSeconds === null
      ? ['Kind: image or text post']
      : [`Length: ${formatVideoClock(link.durationSeconds * 1000)}`]),
    ...(link.origin === MediaLinkOrigin.SEARCH ? ['Found by: the web search of this turn'] : []),
  ];
}

/** The sentence plus its reason in words. A code a newer server sends adds nothing rather than itself. */
function because(line: string, reasons: Readonly<Record<string, string>>, code: string): string {
  const reason = new Map(Object.entries(reasons)).get(code);
  return reason === undefined ? line : `${line} ${reason}`;
}

function statusLines(link: StoredMediaLink): string[] {
  if (link.failureCode !== undefined) {
    const line =
      link.captionsUnread === true ? LINKED_MEDIA_CAPTIONS_UNREAD_LINE : LINKED_MEDIA_FAILURE_LINE;
    return [because(line, LINKED_MEDIA_FAILURE_REASONS, link.failureCode)];
  }
  const picture = link.durationSeconds === null;
  if (link.transcriptRefusal !== undefined) {
    return [
      because(
        LINKED_MEDIA_NO_TRANSCRIPT_LINE,
        LINKED_MEDIA_TRANSCRIPT_REASONS,
        link.transcriptRefusal,
      ),
    ];
  }
  if (link.fileId !== undefined) {
    return [picture ? LINKED_MEDIA_PICTURE_ATTACHED : LINKED_MEDIA_WATCHED];
  }
  const unseen = picture ? LINKED_MEDIA_PICTURE_NOT_SEEN : LINKED_MEDIA_NOT_WATCHED;
  return link.refusal === undefined
    ? [unseen]
    : [because(LINKED_MEDIA_REFUSAL_LINE, LINKED_MEDIA_REFUSAL_REASONS, link.refusal), unseen];
}

/** A downloaded video carries its own transcript, unless the user's credit refused it. */
function hasOwnWords(link: StoredMediaLink): boolean {
  return link.fileId !== undefined && link.transcriptRefusal === undefined;
}

/** Whether this link's block will list captions with their times. */
function listsTimedCaptions(link: StoredMediaLink): boolean {
  return (
    link.durationSeconds !== null &&
    !hasOwnWords(link) &&
    link.captionsUnread !== true &&
    link.transcript.length > 0
  );
}

/** A video with neither timed captions nor a downloaded file has no times to cite. */
function timeLines(link: StoredMediaLink): string[] {
  return link.durationSeconds === null || link.fileId !== undefined || listsTimedCaptions(link)
    ? []
    : [LINKED_MEDIA_NO_TIMES_LINE];
}

function linkBody(link: StoredMediaLink, captions: string): string {
  const description = defangLinkedText(link.description).trim();
  // A watched video's words arrive as its transcript document: the captions would only repeat them.
  let captionLines: string[] = [];
  if (link.durationSeconds !== null && !hasOwnWords(link) && link.captionsUnread !== true) {
    captionLines =
      captions.length > 0 ? [LINKED_MEDIA_CAPTIONS_LABEL, captions] : [LINKED_MEDIA_NO_CAPTIONS];
  }
  return [
    ...headerLines(link),
    ...(description.length > 0 ? [LINKED_MEDIA_DESCRIPTION_LABEL, description] : []),
    ...statusLines(link),
    ...timeLines(link),
    ...captionLines,
  ].join('\n');
}

function fenceLink(link: StoredMediaLink, captions: string): string {
  return fenceUntrusted({
    tag: LINKED_MEDIA_TAG,
    attributes: [
      ['url', sanitizeWebSourceUrl(link.url)],
      [
        'platform',
        sanitizeFenceAttribute(mediaLinkSiteName(mediaLinkAddress(link)), /["'<>`\\\s]/gu),
      ],
    ],
    body: linkBody(link, captions),
  });
}

/**
 * The turn's platform links as one fenced evidence block within `maxChars` (rule 51): descriptions and headers whole,
 * captions fitted by relevance to the question, so a follow-up about one moment still gets that moment. '' for no link.
 */
export function formatMediaLinkBlock(
  links: readonly StoredMediaLink[],
  maxChars: number,
  question: string,
): string {
  if (links.length === 0) {
    return '';
  }
  const captions = links.map((link) => (hasOwnWords(link) ? '' : captionText(link)));
  const instructions = links.some(listsTimedCaptions)
    ? `${LINKED_MEDIA_INSTRUCTIONS}\n${LINKED_MEDIA_TIMES_ASK}`
    : LINKED_MEDIA_INSTRUCTIONS;
  const frame =
    instructions.length + links.reduce((sum, link) => sum + fenceLink(link, '').length, 0);
  const room = Math.max(MEDIA_LINK_BLOCK_MIN_CAPTION_CHARS * links.length, maxChars - frame);
  const fitted = fitTextsByRelevance(captions, room, question).texts;
  return [
    instructions,
    ...links.map((link, index) => fenceLink(link, fitted.at(index) ?? '')),
  ].join('\n');
}

/**
 * The answer-language note for a user message, or null: the platform's own note about searched videos
 * and a message with neither words nor a link get none.
 */
function linkedMediaLanguageReminder(message: string): string | null {
  if (message === SEARCHED_VIDEOS_NOTE) {
    return null;
  }
  const words = message
    .replaceAll(WRITTEN_WEB_ADDRESS_PATTERN, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
  if (/\p{L}/u.test(words)) {
    const quoted = JSON.stringify(words.slice(0, LINKED_MEDIA_TURN_WORDS_MAX_CHARS));
    return LINKED_MEDIA_TURN_LANGUAGE_WORDS.replace('{WORDS}', () => quoted);
  }
  return words === message.trim() ? null : LINKED_MEDIA_TURN_LANGUAGE_LINK_ONLY;
}

/** The note for the user's latest stored message, as a context field; empty when it earns none. */
export function linkedLanguageNoteFields(
  messages: readonly { id: string; role: string; content: string }[],
): { linkedLanguageNote?: { messageId: string; note: string } } {
  const asked = [...messages].reverse().find((message) => message.role === 'USER');
  const note = asked === undefined ? null : linkedMediaLanguageReminder(asked.content);
  return asked === undefined || note === null
    ? {}
    : { linkedLanguageNote: { messageId: asked.id, note } };
}

/** A downloaded video's transcript and frame notes, or a picture's extracted text, fenced like the page they came from. */
export function fenceLinkedFileText(text: string): string {
  return fenceUntrusted({
    tag: LINKED_MEDIA_TAG,
    attributes: [['kind', 'downloaded-media']],
    body: `${LINKED_MEDIA_FILE_NOTE}\n${defangLinkedText(text)}`,
  });
}
