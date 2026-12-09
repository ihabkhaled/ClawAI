import {
  PLATFORM_CONTENT_ACCEPT_HTML,
  PLATFORM_CONTENT_ACCEPT_JSON,
} from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import type {
  PlatformContentBlocked,
  PlatformContentContext,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';

export const BLOG_ACCEPT_XML = 'application/rss+xml, application/xml;q=0.9, text/xml;q=0.8';

/** GET one public body as text, or the platform's own refusal. */
export async function fetchBlogText(
  ctx: PlatformContentContext,
  url: string,
  accept: string,
): Promise<string | PlatformContentBlocked> {
  const fetched = await ctx.fetchPublic(url, { accept });
  return isBlocked(fetched) ? fetched : fetched.text;
}

/** GET and parse one JSON body. A body that is not JSON is `not-found`, never a guess. */
export async function fetchBlogJson(
  ctx: PlatformContentContext,
  url: string,
  platform: string,
): Promise<unknown | PlatformContentBlocked> {
  const text = await fetchBlogText(ctx, url, PLATFORM_CONTENT_ACCEPT_JSON);
  if (typeof text !== 'string') {
    return text;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return blocked(
      PlatformContentBlockedReason.NOT_FOUND,
      `${platform} returned no readable public data for this link.`,
    );
  }
}

export async function fetchBlogHtml(
  ctx: PlatformContentContext,
  url: string,
): Promise<string | PlatformContentBlocked> {
  return fetchBlogText(ctx, url, PLATFORM_CONTENT_ACCEPT_HTML);
}

/** A plain object, or undefined. */
export function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** `isBlocked` for a parsed JSON value that may be null or a primitive. */
export function isBlockedValue(value: unknown): value is PlatformContentBlocked {
  return typeof value === 'object' && value !== null && isBlocked(value);
}
