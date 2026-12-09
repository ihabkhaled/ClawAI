import { blockedFromError } from '../utilities/blocked.utility';
import type {
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformFetched,
} from '../types/platform-content.types';

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** GET through the context; a throw from the fetch path becomes the platform's own refusal, never a crash. */
export async function fetchOrBlock(
  ctx: PlatformContentContext,
  platform: string,
  url: string,
  accept: string,
): Promise<PlatformFetched | PlatformContentBlocked> {
  try {
    return await ctx.fetchPublic(url, { accept });
  } catch (error) {
    return blockedFromError(error, platform);
  }
}
