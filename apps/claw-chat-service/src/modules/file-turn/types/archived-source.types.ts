import type { FileRef } from './file-turn.types';

/** The files of an archive a request is about: to work on, wanted as they are, or to choose from. */
export type ArchivedSources =
  | { kind: 'HAND_OVER'; fileIds: string[] }
  | { kind: 'TAKE'; sources: FileRef[] }
  | { kind: 'CHOOSE'; names: string[] };
