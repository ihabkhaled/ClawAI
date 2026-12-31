import { MediaLinkFailureCode } from '@claw/shared-types';
import { instructsAModel } from '@claw/shared-utilities';

import { MediaLinkOrigin } from '../../../common/enums/media-link-origin.enum';
import {
  ACRONYM_PATTERN,
  DIGIT_AS_LETTER_PATTERN,
  FOLLOW_UP_WORDS,
  LANGUAGE_NEUTRAL_WORDS,
  LINKED_MEDIA_CAPTIONS_LABEL,
  LINKED_MEDIA_CAPTIONS_UNREAD_LINE,
  LINKED_MEDIA_CLOSING_TAG_DEFANGED,
  LINKED_MEDIA_CLOSING_TAG_PATTERN,
  LINKED_MEDIA_DESCRIPTION_LABEL,
  LINKED_MEDIA_DOWNLOAD_FAILED_LINE,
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
  LINKED_MEDIA_TURN_LANGUAGE_CLOSING,
  LINKED_MEDIA_TURN_LANGUAGE_EARLIER,
  LINKED_MEDIA_TURN_LANGUAGE_LINK_ONLY,
  LINKED_MEDIA_TURN_LANGUAGE_NAME_ONLY,
  LINKED_MEDIA_TURN_LANGUAGE_NO_WORDS,
  LINKED_MEDIA_TURN_LANGUAGE_SEEN,
  LINKED_MEDIA_TURN_LANGUAGE_WORDS,
  LINKED_MEDIA_TURN_WORDS_MAX_CHARS,
  LINKED_MEDIA_WATCHED,
  LINKED_MEDIA_WITHHELD_LINE,
  MEDIA_LINK_BLOCK_MIN_CAPTION_CHARS,
  MEDIA_LINK_CUES_PER_PARAGRAPH,
  PLATFORM_CONTENT_BLOCKED_LINE,
  PLATFORM_CONTENT_BLOCKED_REASONS,
  PLATFORM_CONTENT_COMMENTS_LABEL,
  PLATFORM_CONTENT_IMAGE_NOTES_LABEL,
  PLATFORM_CONTENT_INSTRUCTIONS,
  PLATFORM_CONTENT_MAX_COMMENTS,
  PLATFORM_CONTENT_NOTES_LABEL,
  PLATFORM_CONTENT_PROVENANCE_LINES,
  PLATFORM_CONTENT_TEXT_LABEL,
  PLATFORM_CONTENT_TRANSCRIPT_LABEL,
  PLATFORM_CONTENT_UNREAD_LINE,
  QUOTED_TEXT_PATTERN,
  SEARCHED_VIDEOS_NOTE,
  SEEN_LANGUAGE_DECIDING_SCORE,
  SEEN_LANGUAGE_MAX_WORDS,
  WRITTEN_WEB_ADDRESS_PATTERN,
} from '../constants/media-link.constants';
import { APP_LANGUAGES } from '../constants/harness-language.constants';
import type { StoredMediaLink } from '../types/media-link-turn.types';
import { currentAppLanguage } from './app-language.utility';
import { DEEP_RESEARCH_LATIN_WORDS } from '../constants/deep-research-language.constants';
import { earlierLanguageOf, languageOfText, namesLanguage } from './deep-research-language.utility';
import { languageNameOf } from './harness-language.utility';
import { screenLinkedText } from './linked-text-safety.utility';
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

function kindLine(link: StoredMediaLink): string[] {
  if (link.blockedReason !== undefined) {
    return [];
  }
  if (link.content !== undefined) {
    return [`Kind: ${oneLine(link.content.kind)}`];
  }
  return link.durationSeconds === null
    ? ['Kind: image or text post']
    : [`Length: ${formatVideoClock(link.durationSeconds * 1000)}`];
}

function headerLines(link: StoredMediaLink): string[] {
  return [
    `Title: ${oneLine(link.title)}`,
    `Platform: ${oneLine(mediaLinkSiteName(mediaLinkAddress(link)))}`,
    ...(link.uploader === null
      ? []
      : [`${link.content === undefined ? 'Uploader' : 'Author'}: ${oneLine(link.uploader)}`]),
    ...(link.content?.publishedAt === undefined
      ? []
      : [`Published: ${oneLine(link.content.publishedAt)}`]),
    ...kindLine(link),
    ...(link.origin === MediaLinkOrigin.SEARCH ? ['Found by: the web search of this turn'] : []),
  ];
}

/** The sentence plus its reason in words. A code a newer server sends adds nothing rather than itself. */
function because(line: string, reasons: Readonly<Record<string, string>>, code: string): string {
  const reason = new Map(Object.entries(reasons)).get(code);
  return reason === undefined ? line : `${line} ${reason}`;
}

/** Where a platform page's words came from, and anything the reader noted about them. */
function platformContentStatusLines(link: StoredMediaLink): string[] {
  const content = link.content;
  if (content === undefined) {
    return [];
  }
  const source = PLATFORM_CONTENT_PROVENANCE_LINES[content.provenance].replace('{URL}', () =>
    sanitizeWebSourceUrl(link.url),
  );
  const notes = content.warnings
    .map((warning) => oneLine(warning))
    .filter((note) => note.length > 0);
  return [
    source,
    ...(notes.length > 0
      ? [PLATFORM_CONTENT_NOTES_LABEL, ...notes.map((note) => `- ${note}`)]
      : []),
  ];
}

/** The page's pictures and comments, each comment one quoted line: strangers' words, defanged, never a heading. */
function platformContentExtraLines(link: StoredMediaLink): string[] {
  const content = link.content;
  if (content === undefined) {
    return [];
  }
  const notes = content.imageNotes.map((note) => oneLine(note)).filter((note) => note.length > 0);
  const comments = content.comments.slice(0, PLATFORM_CONTENT_MAX_COMMENTS).map((comment) => {
    const who = [comment.author, comment.publishedAt]
      .flatMap((part) => (part === undefined ? [] : [oneLine(part)]))
      .filter((part) => part.length > 0)
      .join(', ');
    return `> ${who.length > 0 ? `(${who}) ` : ''}${JSON.stringify(oneLine(comment.text))}`;
  });
  return [
    ...(notes.length > 0
      ? [PLATFORM_CONTENT_IMAGE_NOTES_LABEL, ...notes.map((note) => `- ${note}`)]
      : []),
    ...(comments.length > 0 ? [PLATFORM_CONTENT_COMMENTS_LABEL, ...comments] : []),
  ];
}

/** A page's transcript lines, timed when the reader gave a time. */
function platformTranscriptText(link: StoredMediaLink): string {
  return (link.content?.transcript ?? [])
    .map((line) =>
      line.t === undefined
        ? oneLine(line.text)
        : `[${formatVideoClock(line.t * 1000)}] ${oneLine(line.text)}`,
    )
    .join('\n');
}

/** What of a link that failed is still known. A title means it was described before the failure. */
function failureLine(link: StoredMediaLink): string {
  if (link.captionsUnread === true) {
    return LINKED_MEDIA_CAPTIONS_UNREAD_LINE;
  }
  return link.title.length > 0 ? LINKED_MEDIA_DOWNLOAD_FAILED_LINE : LINKED_MEDIA_FAILURE_LINE;
}

function statusLines(link: StoredMediaLink): string[] {
  if (link.blockedReason !== undefined) {
    const line =
      link.failureCode === MediaLinkFailureCode.BLOCKED_BY_PLATFORM
        ? PLATFORM_CONTENT_BLOCKED_LINE
        : PLATFORM_CONTENT_UNREAD_LINE;
    return [because(line, PLATFORM_CONTENT_BLOCKED_REASONS, link.blockedReason)];
  }
  if (link.content !== undefined) {
    return platformContentStatusLines(link);
  }
  if (link.failureCode !== undefined) {
    return [because(failureLine(link), LINKED_MEDIA_FAILURE_REASONS, link.failureCode)];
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

function linkBody(link: StoredMediaLink, captions: string, withheld: boolean): string {
  const description = defangLinkedText(link.description).trim();
  if (link.content !== undefined) {
    return [
      ...headerLines(link),
      ...(withheld ? [LINKED_MEDIA_WITHHELD_LINE] : []),
      ...(description.length > 0 ? [PLATFORM_CONTENT_TEXT_LABEL, description] : []),
      ...statusLines(link),
      ...(captions.length > 0 ? [PLATFORM_CONTENT_TRANSCRIPT_LABEL, captions] : []),
      ...platformContentExtraLines(link),
    ].join('\n');
  }
  // A watched video's words arrive as its transcript document: the captions would only repeat them.
  let captionLines: string[] = [];
  if (link.durationSeconds !== null && !hasOwnWords(link) && link.captionsUnread !== true) {
    captionLines =
      captions.length > 0 ? [LINKED_MEDIA_CAPTIONS_LABEL, captions] : [LINKED_MEDIA_NO_CAPTIONS];
  }
  return [
    ...headerLines(link),
    ...(withheld ? [LINKED_MEDIA_WITHHELD_LINE] : []),
    ...(description.length > 0 ? [LINKED_MEDIA_DESCRIPTION_LABEL, description] : []),
    ...statusLines(link),
    ...timeLines(link),
    ...captionLines,
  ].join('\n');
}

function fenceLink(link: StoredMediaLink, captions: string, withheld: boolean): string {
  return fenceUntrusted({
    tag: LINKED_MEDIA_TAG,
    attributes: [
      ['url', sanitizeWebSourceUrl(link.url)],
      [
        'platform',
        sanitizeFenceAttribute(mediaLinkSiteName(mediaLinkAddress(link)), /["'<>`\\\s]/gu),
      ],
    ],
    body: linkBody(link, captions, withheld),
  });
}

/**
 * The turn's platform links as one fenced evidence block within `maxChars` (rule 51): descriptions and headers whole,
 * captions fitted by relevance to the question, so a follow-up about one moment still gets that moment. '' for no link.
 */
export function formatMediaLinkBlock(
  stored: readonly StoredMediaLink[],
  maxChars: number,
  question: string,
): string {
  if (stored.length === 0) {
    return '';
  }
  const screened = stored.map(screenLinkedText);
  const links = screened.map(({ link }) => link);
  const withheldAt = (index: number): boolean => screened.at(index)?.withheld === true;
  const captions = links.map((link) => {
    if (link.content !== undefined) {
      return platformTranscriptText(link);
    }
    return hasOwnWords(link) ? '' : captionText(link);
  });
  const withTimes = links.some(listsTimedCaptions)
    ? `${LINKED_MEDIA_INSTRUCTIONS}\n${LINKED_MEDIA_TIMES_ASK}`
    : LINKED_MEDIA_INSTRUCTIONS;
  const instructions = links.some(
    (link) => link.content !== undefined || link.blockedReason !== undefined,
  )
    ? `${withTimes}\n${PLATFORM_CONTENT_INSTRUCTIONS}`
    : withTimes;
  const frame =
    instructions.length +
    links.reduce((sum, link, index) => sum + fenceLink(link, '', withheldAt(index)).length, 0);
  const room = Math.max(MEDIA_LINK_BLOCK_MIN_CAPTION_CHARS * links.length, maxChars - frame);
  const fitted = fitTextsByRelevance(captions, room, question).texts;
  return [
    instructions,
    ...links.map((link, index) => fenceLink(link, fitted.at(index) ?? '', withheldAt(index))),
  ].join('\n');
}

/**
 * Whether a few words are only a name, a number or a word every language uses ("BTC", "iphone 18", "ok", "pdf"), so they
 * show no language. More than three words make a sentence. A number beside a word counts: a model name is far more common than "page 2".
 */
function isNameOnly(words: string): boolean {
  const tokens = words.split(' ').map((word) => word.replaceAll(/^\P{L}+|[^\p{L}\p{N}]+$/gu, ''));
  const isNeutral = (word: string): boolean =>
    ACRONYM_PATTERN.test(word) || LANGUAGE_NEUTRAL_WORDS.has(word.toLowerCase());
  return (
    tokens.at(3) === undefined &&
    languageOfText(words) === undefined &&
    !DIGIT_AS_LETTER_PATTERN.test(words) &&
    (/\p{N}/u.test(words) || tokens.every((word) => isNeutral(word)))
  );
}

/**
 * The Latin-script language a short message is plainly in (another script shows its own). Undefined when code cannot be
 * sure, when the message may quote other text, and when it names a language, because it may ask for that one.
 */
function seenLanguageOf(message: string, words: string): string | undefined {
  const tokens = words.toLowerCase().split(' ');
  if (
    tokens.length > SEEN_LANGUAGE_MAX_WORDS ||
    QUOTED_TEXT_PATTERN.test(message) ||
    namesLanguage(message)
  ) {
    return undefined;
  }
  const read = languageOfText(words, SEEN_LANGUAGE_DECIDING_SCORE);
  if (read !== undefined) {
    return DEEP_RESEARCH_LATIN_WORDS.has(read) ? read : undefined;
  }
  const opening = tokens
    .slice(0, 2)
    .map((token) => FOLLOW_UP_WORDS.get(token))
    .find((tag) => tag !== undefined);
  return opening !== undefined && languageOfText(words) === opening ? opening : undefined;
}

/**
 * The answer-language note for a user message, or null: the platform's own note about searched videos
 * and an empty message get none.
 */
function linkedMediaLanguageReminder(message: string, fallback: string): string | null {
  if (message === SEARCHED_VIDEOS_NOTE || message.trim().length === 0) {
    return null;
  }
  const words = message
    .replaceAll(WRITTEN_WEB_ADDRESS_PATTERN, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
  if (/\p{L}/u.test(words)) {
    const quoted = JSON.stringify(words.slice(0, LINKED_MEDIA_TURN_WORDS_MAX_CHARS));
    const note = isNameOnly(words)
      ? LINKED_MEDIA_TURN_LANGUAGE_NAME_ONLY
      : LINKED_MEDIA_TURN_LANGUAGE_WORDS;
    const seen = seenLanguageOf(message.trim(), words);
    const reminder = note
      .replace('{FALLBACK}', () => fallback)
      .replace('{SEEN}', () =>
        seen === undefined
          ? ''
          : LINKED_MEDIA_TURN_LANGUAGE_SEEN.replace('{LANGUAGE}', () => languageNameOf(seen)),
      )
      .replace('{WORDS}', () => quoted);
    return seen === undefined
      ? reminder
      : `${reminder}\n${LINKED_MEDIA_TURN_LANGUAGE_CLOSING.replace('{LANGUAGE}', () => languageNameOf(seen))}`;
  }
  const note =
    words.length === 0 ? LINKED_MEDIA_TURN_LANGUAGE_LINK_ONLY : LINKED_MEDIA_TURN_LANGUAGE_NO_WORDS;
  return note.replace('{FALLBACK}', () => fallback);
}

/**
 * The language the app is shown in, by its English name: this request's (a mode answers inside it), else the one stored
 * with the message (an ordinary answer runs from the queue), else English.
 */
function appLanguageNameOf(metadata: unknown): string {
  const stored: unknown =
    typeof metadata === 'object' && metadata !== null
      ? Reflect.get(metadata, 'appLanguage')
      : undefined;
  const known = typeof stored === 'string' && APP_LANGUAGES.has(stored) ? stored : undefined;
  return languageNameOf(currentAppLanguage() ?? known ?? 'en');
}

/**
 * What to answer in when the newest message shows no language ("ok", an emoji): the language the user's earlier messages
 * are in, named here so the model does not have to work it out; when they show none either, the app's.
 */
function fallbackLanguageOf(
  earlier: readonly { role: string; content: string }[],
  metadata: unknown,
): string {
  const shown = earlierLanguageOf(earlier);
  if (shown !== undefined) {
    return languageNameOf(shown);
  }
  const app = appLanguageNameOf(metadata);
  return earlier.some((message) => message.role === 'USER')
    ? LINKED_MEDIA_TURN_LANGUAGE_EARLIER.replace('{APP}', () => app)
    : app;
}

/** The note for the user's latest stored message, as a context field; empty when it earns none. */
export function linkedLanguageNoteFields(
  messages: readonly { id: string; role: string; content: string; metadata?: unknown }[],
): { linkedLanguageNote?: { messageId: string; note: string } } {
  const at = messages.map((message) => message.role).lastIndexOf('USER');
  const asked = messages.at(at);
  if (at < 0 || asked === undefined) {
    return {};
  }
  const fallback = fallbackLanguageOf(messages.slice(0, at), asked.metadata);
  const note = linkedMediaLanguageReminder(asked.content, fallback);
  return note === null ? {} : { linkedLanguageNote: { messageId: asked.id, note } };
}

/** A downloaded video's transcript and frame notes, or a picture's extracted text, fenced like the page they came from. */
export function fenceLinkedFileText(text: string): string {
  return fenceUntrusted({
    tag: LINKED_MEDIA_TAG,
    attributes: [['kind', 'downloaded-media']],
    body: `${LINKED_MEDIA_FILE_NOTE}\n${
      instructsAModel(text) ? LINKED_MEDIA_WITHHELD_LINE : defangLinkedText(text)
    }`,
  });
}
