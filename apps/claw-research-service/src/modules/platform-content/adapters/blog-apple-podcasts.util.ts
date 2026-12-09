import { asString } from './blog-fetch.util';

export const LOOKUP_HOST = 'itunes.apple.com';
export const COUNTRY = /^[a-z]{2}$/u;
export const SHOW_ID = /^id(\d{4,12})$/u;
export const EPISODE_ID = /^\d{4,15}$/u;
export const MAX_EPISODES_LOOKED_AT = 200;

export function pick(value: unknown): string | undefined {
  return typeof value === 'number' ? String(value) : asString(value);
}
