import { isIP } from 'node:net';

import {
  EMAIL_SCHEMA,
  ERROR_CODE_PATTERN,
  KNOWN_LINE_CODE_PATTERN,
  ROUTE_MASK,
  ROUTE_MAX_SEGMENTS,
  ROUTE_SENSITIVE_SEGMENTS,
  ROUTE_WORD_PATTERN,
  WINDOW_LEVELS,
  WINDOW_METHODS,
  WINDOW_UNKNOWN_LEVEL,
} from '../constants/log-window-fields.constants';

/** The value when it is a string of the whole given shape. */
export function matching(value: unknown, pattern: RegExp): string | undefined {
  return typeof value === 'string' && pattern.test(value) ? value : undefined;
}

export function toSafeLevel(value: string): string {
  const level = value.toUpperCase();
  return WINDOW_LEVELS.has(level) ? level : WINDOW_UNKNOWN_LEVEL;
}

export function toSafeStatus(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599
    ? value
    : undefined;
}

export function toSafeMethod(value: unknown): string | undefined {
  const method = typeof value === 'string' ? value.toUpperCase() : '';
  return WINDOW_METHODS.has(method) ? method : undefined;
}

/** The path only: no origin, query or fragment, and only route words kept. */
export function toSafeRoute(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.startsWith('/')) {
    return undefined;
  }
  const [path = ''] = value.split(/[?#;]/u, 1);
  let hidden = false;
  const segments = path
    .split('/')
    .slice(1, ROUTE_MAX_SEGMENTS + 1)
    .map((segment) => {
      const safe = segment === '' || (!hidden && ROUTE_WORD_PATTERN.test(segment));
      hidden ||= ROUTE_SENSITIVE_SEGMENTS.has(segment.toLowerCase());
      return safe ? segment : ROUTE_MASK;
    });
  return `/${segments.join('/')}`;
}

export function toSafeEmail(value: unknown): string | undefined {
  const parsed = EMAIL_SCHEMA.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function toSafeIp(value: unknown): string | undefined {
  // A zone ID (`fe80::1%text`) is free text, so it is refused.
  return typeof value === 'string' && !value.includes('%') && isIP(value) !== 0 ? value : undefined;
}

/** The structured error code, else a known code word found in the line. */
export function toSafeCode(errorCode: unknown, message: string): string | undefined {
  return matching(errorCode, ERROR_CODE_PATTERN) ?? KNOWN_LINE_CODE_PATTERN.exec(message)?.[1];
}
