import type { FileOpType } from '@claw/shared-types';

export type FileRouteReplyKey =
  | 'cannotDo'
  | 'leftOut'
  | 'missed'
  | 'trackLeftOut'
  | 'soundUnreadable'
  | 'checkNumbers'
  | 'nextFile'
  | 'sourceCut'
  | 'tooLong'
  | 'archiveLink'
  | 'changes'
  | 'unlocked'
  | 'reworded'
  | 'rewritten'
  | 'wordsKept'
  | 'subtitleTrack';

export type FileRouteReplies = Readonly<Record<FileRouteReplyKey, string>>;
export type FileOpNames = Readonly<Record<FileOpType, string>>;
