import type { MediaLinkDescription } from '@claw/shared-types';

import type { LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import type { FileRef } from './file-turn.types';

export type PlatformMediaFormat = 'mp3' | 'm4a' | 'mp4';

/** live-service `POST internal/platform-media/deliver`. */
export type PlatformMediaRequest = {
  userId: string;
  url: string;
  format: PlatformMediaFormat;
  rightsConfirmed: boolean;
  language: string;
};

export type PlatformMediaAnswer =
  | {
      ok: true;
      fileId: string;
      format: PlatformMediaFormat;
      durationSeconds: number;
      bytes: number;
      /** Public text of the video, written by a stranger. */
      summarySource: MediaLinkDescription | null;
    }
  | { ok: false; code: string; limit?: number | null; message: string };

export type PlatformMediaFile = Extract<PlatformMediaAnswer, { ok: true }>;

/** One file to fetch: a link in one type. */
export type PlatformMediaJob = { link: FileRef; format: PlatformMediaFormat };

/**
 * What the platform step did: said something final, or fetched the files the request goes on with,
 * so a trim or a type live-service does not make is done on them.
 */
export type PlatformStep =
  | { kind: 'REPLY'; reply: LinkFileReply }
  | { kind: 'FETCHED'; sources: FileRef[]; files: PlatformMediaFile[] };
