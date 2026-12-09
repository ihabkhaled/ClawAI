import { PLATFORM_CONTENT_ACCEPT_HTML } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  SOCIAL_MAX_HTML_CHARS,
  TELEGRAM_CHANNEL,
  TELEGRAM_HOST,
  TELEGRAM_POST_ID,
  TELEGRAM_RESERVED,
} from './social-adapter.constants';
import { fetchOrBlock } from './social-json.util';
import { socialRecord } from './social-record.util';
import { fragmentToText, withCounts } from './social-text.util';

const TEXT_BLOCK = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/iu;
const OWNER = /class="tgme_widget_message_owner_name"[^>]*>([\s\S]*?)<\/a>/iu;
const DATETIME = /<time[^>]*\bdatetime="([^"]+)"/iu;
const VIEWS = /class="tgme_widget_message_views"[^>]*>([^<]{1,20})</iu;
const PHOTO = /tgme_widget_message_photo_wrap[^>]*background-image:url\('([^']+)'\)/iu;
const ERROR_BLOCK = /tgme_widget_message_error/iu;

export function matchTelegram(url: URL): PlatformContentMatch | null {
  if (bareHost(url) !== TELEGRAM_HOST) {
    return null;
  }
  const parts = pathSegments(url);
  const rest = parts[0] === 's' ? parts.slice(1) : parts;
  const [channel = '', id = ''] = rest;
  if (
    rest.length !== 2 ||
    !TELEGRAM_CHANNEL.test(channel) ||
    TELEGRAM_RESERVED.has(channel.toLowerCase()) ||
    !TELEGRAM_POST_ID.test(id)
  ) {
    return null;
  }
  return {
    platform: 'Telegram',
    canonicalUrl: `https://${TELEGRAM_HOST}/${channel}/${id}`,
    kind: PlatformContentKind.POST,
    params: { channel, id },
  };
}

/** The HTML of the one message: from its `data-post` marker to the next message, or the whole embed page. */
function messageHtml(html: string, channel: string, id: string): string {
  const marker = `data-post="${channel}/${id}"`;
  const start = html.toLowerCase().indexOf(marker.toLowerCase());
  if (start < 0) {
    return html;
  }
  const next = html.indexOf('data-post="', start + marker.length);
  return html.slice(start, next < 0 ? undefined : next);
}

async function readTelegram(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const channel = match.params['channel'] ?? '';
  const id = match.params['id'] ?? '';
  const fetched = await fetchOrBlock(
    ctx,
    'Telegram',
    `https://${TELEGRAM_HOST}/${channel}/${id}?embed=1&mode=tme`,
    PLATFORM_CONTENT_ACCEPT_HTML,
  );
  if (isBlocked(fetched)) {
    return fetched;
  }
  const page = fetched.text.slice(0, SOCIAL_MAX_HTML_CHARS);
  const html = messageHtml(page, channel, id);
  const text = fragmentToText(TEXT_BLOCK.exec(html)?.[1] ?? '');
  const photo = PHOTO.exec(html)?.[1];
  if (ERROR_BLOCK.test(page) || (text.length === 0 && photo === undefined)) {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      'Telegram shows no public message at this link (private channel, no web preview, or deleted).',
    );
  }
  const owner = fragmentToText(OWNER.exec(html)?.[1] ?? '');
  const views = fragmentToText(VIEWS.exec(html)?.[1] ?? '');
  const warnings: string[] = [];
  if (photo !== undefined) {
    warnings.push('the message has a photo; Telegram gives it no alt text');
  }
  if (text.length === 0) {
    warnings.push('the message has no text');
  }
  return socialRecord(match, {
    caption: withCounts(text, [views.length > 0 ? `${views} views` : undefined]),
    author: owner.length > 0 ? owner : channel,
    publishedAt: toIsoDate(DATETIME.exec(html)?.[1]),
    thumbnailUrl: photo,
    warnings,
  });
}

/** Telegram: the public web preview of a channel post (no login, no API, comments are not public there). */
export const TELEGRAM_ADAPTER: PlatformContentAdapter = {
  id: 'social-telegram',
  hosts: [TELEGRAM_HOST],
  capabilities: { transcript: false, comments: false },
  match: matchTelegram,
  read: readTelegram,
};
