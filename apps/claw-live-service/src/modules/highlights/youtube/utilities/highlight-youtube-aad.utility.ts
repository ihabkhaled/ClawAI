import {
  HIGHLIGHT_AAD_CLIENT_SECRET,
  HIGHLIGHT_AAD_REFRESH_TOKEN,
  HIGHLIGHT_AAD_SESSION,
  HIGHLIGHT_AAD_VERIFIER,
  HIGHLIGHT_YOUTUBE_APP_ID,
} from '../constants/highlight-youtube.constants';

// The additional authenticated data of each sealed value. The parts are database ids, channel ids
// and client ids, none of which can hold a `:`.

export function highlightClientSecretAad(clientId: string): string {
  return `${HIGHLIGHT_AAD_CLIENT_SECRET}:${HIGHLIGHT_YOUTUBE_APP_ID}:${clientId}`;
}

export function highlightRefreshTokenAad(userId: string, channelId: string): string {
  return `${HIGHLIGHT_AAD_REFRESH_TOKEN}:${userId}:${channelId}`;
}

export function highlightVerifierAad(userId: string, stateHash: string): string {
  return `${HIGHLIGHT_AAD_VERIFIER}:${userId}:${stateHash}`;
}

export function highlightSessionAad(userId: string, publicationId: string): string {
  return `${HIGHLIGHT_AAD_SESSION}:${userId}:${publicationId}`;
}
