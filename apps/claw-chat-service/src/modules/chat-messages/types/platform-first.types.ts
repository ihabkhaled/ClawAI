import type { FileIntent } from '@claw/shared-types';

/** The part of routing's file reading that decides whether the turn is a document wish. */
export type FileReading = Pick<FileIntent, 'action' | 'outputFormats' | 'sources'>;

/** What a document wish of the message is, read from routing's reading of the file work. */
export type DocumentWish = 'DOCUMENT' | 'TEXT' | null;

/** Everything "file work steps aside for a connected platform" decides from. */
export type PlatformFirstSignals = {
  wish: DocumentWish;
  /** A platform is connected for this user. */
  hasConnected: boolean;
  /** The message brings an attachment, a link, or names a stored file. */
  ownSource: boolean;
  /** A platform action or object of the message (action only, when it wishes a text file). */
  cue: boolean;
  /** The message names a connected platform. */
  named: boolean;
  /** The latest answered turn used a connected platform's tools. */
  continues: boolean;
};
