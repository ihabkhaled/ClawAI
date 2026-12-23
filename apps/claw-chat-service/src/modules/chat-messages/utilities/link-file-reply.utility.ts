import { type DeliverFileResponse, LinkFileFormat } from '@claw/shared-types';

import { LINK_FILE_REPLIES } from '../constants/link-file-replies.constants';
import type {
  LinkAnswerTurn,
  LinkReplyKey,
  LinkReplyTemplates,
} from '../types/link-file-turn.types';
import type { ConfirmationLocale } from '../types/save-to-context.types';
import { detectConfirmationLocale } from './save-confirmation.utility';

/** The planner's language when the platform speaks it, else the script and words of the message. */
export function linkReplyLocale(language: string | undefined, message: string): ConfirmationLocale {
  return language !== undefined && Object.hasOwn(LINK_FILE_REPLIES, language)
    ? (language as ConfirmationLocale)
    : detectConfirmationLocale(message);
}

export function linkReplyText(
  key: LinkReplyKey,
  locale: ConfirmationLocale,
  values: Readonly<Record<string, string>> = {},
): string {
  const templates: LinkReplyTemplates = Reflect.get(LINK_FILE_REPLIES, locale);
  const template: string = Reflect.get(templates, key);
  const given = new Map(Object.entries(values));
  return template.replaceAll(/\{(\w+)\}/gu, (whole, name: string) => given.get(name) ?? whole);
}

/** The defaults taken on the user's behalf, said out loud. */
export function defaultNotes(turn: LinkAnswerTurn, result: DeliverFileResponse): string {
  const { width, height } = result.output ?? {};
  const resized =
    width === undefined || height === undefined
      ? ''
      : ` ${linkReplyText('resized', turn.locale, { size: `${String(width)}x${String(height)}` })}`;
  const earlier = turn.fromEarlier ? ` ${linkReplyText('fromEarlier', turn.locale)}` : '';
  return `${resized}${earlier}`;
}

/** What the reply calls the source: "people.xlsx", never "application/vnd.openxmlformats-…". */
export function sourceLabel({ sourceMimeType, sourceName }: DeliverFileResponse): string {
  return sourceMimeType === undefined || sourceMimeType.startsWith('application/')
    ? sourceName
    : sourceMimeType;
}

/** "mp3" asked of a link that already is one means the file itself. */
export function formatOfLink(formatName: string, url: string | undefined): LinkFileFormat | null {
  if (url === undefined || formatName === '' || !URL.canParse(url)) {
    return null;
  }
  const path = new URL(url).pathname.toLowerCase();
  return path.endsWith(`.${formatName}`) ? LinkFileFormat.ORIGINAL : null;
}
