import {
  HIGHLIGHT_TIKTOK_AAD_CLIENT_SECRET,
  HIGHLIGHT_TIKTOK_AAD_REFRESH_TOKEN,
  HIGHLIGHT_TIKTOK_APP_ID,
} from '../constants/highlight-tiktok.constants';

// The additional authenticated data of each sealed value: a value opens only for its own row.

export function highlightTiktokSecretAad(clientKey: string): string {
  return `${HIGHLIGHT_TIKTOK_AAD_CLIENT_SECRET}:${HIGHLIGHT_TIKTOK_APP_ID}:${clientKey}`;
}

export function highlightTiktokTokenAad(userId: string, openId: string): string {
  return `${HIGHLIGHT_TIKTOK_AAD_REFRESH_TOKEN}:${userId}:${openId}`;
}
