import type {
  FileErrorCode,
  FileFormat,
  FileIntent,
  FileManifestEntry,
  FileOp,
  FileSourceHandle,
  TurnIntentPayload,
} from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import type { GeneratedRef, LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import type { ConfirmationLocale } from '../../chat-messages/types/save-to-context.types';
import type { FilePendingKind } from '../enums/file-pending-kind.enum';
import type { FileRefOrigin } from '../enums/file-ref-origin.enum';
import type { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type { FileWork } from './file-work.types';

/** One thing a turn can act on, with what the server knows about it. Never sent to a model whole. */
export type FileRef = Omit<FileManifestEntry, 'pages' | 'durationSec'> & {
  fileId?: string;
  url?: string;
  /** A link of a media platform: its sound or picture goes through live-service. */
  platform?: boolean;
  /** PASTE and THREAD: the words themselves. */
  text?: string;
  /** Null when the type is unknown to the capability matrix. */
  format: FileFormat | null;
  origin: FileRefOrigin;
  /** The service that knows this file did not answer: it is there, and cannot be worked on now. */
  away?: true;
};

/** Where a stored file may be found before its name is known. */
export type FileCandidate = {
  handle: FileSourceHandle;
  origin: FileRefOrigin;
  fileId?: string;
  generation?: GeneratedRef;
  url?: string;
  platform?: boolean;
};

export type FilePending = {
  kind: FilePendingKind;
  /** The question as the user saw it. */
  question: string;
  /** The request it was about, in the user's words. Never holds a password. */
  request: string;
  intent: FileIntent;
  /** The files the stored intent is about: handles shift from one turn to the next. */
  refs: FileRef[];
};

export type FileTurnRequest = {
  userId: string;
  threadId: string;
  /** The window up to and including the turn's user message, oldest first. */
  messages: ChatMessage[];
  turnIntent?: TurnIntentPayload | undefined;
  /** Routing sent this turn to a file or media generator. */
  isGenerationTurn: boolean;
  isMediaTurn: boolean;
};

export type FileTurnOutcome =
  | {
      kind: FileTurnOutcomeKind.NONE;
      fileIds: string[];
      /** File work stepped aside because a connected platform owns the turn. */
      platformFirst?: true;
    }
  | { kind: FileTurnOutcomeKind.REPLY; reply: LinkFileReply }
  | { kind: FileTurnOutcomeKind.WORK; work: FileWork; fileIds: string[] };

/** One request being carried out. */
export type FileTurn = {
  userId: string;
  threadId: string;
  latest: ChatMessage;
  messages: ChatMessage[];
  intent: FileIntent;
  sources: FileRef[];
  /** What the user asked for, in their words, without a password. */
  request: string;
  locale: ConfirmationLocale;
  /** `SECRET_1` to the value it stands for. Never logged, stored or shown to a model. */
  secrets: ReadonlyMap<string, string>;
  /** Values the user gave as a password, not ones merely tried out of the message. */
  clearSecrets: ReadonlySet<string>;
  reservation: { userMessageId: string; regenerateCounter: number };
  startedAt: number;
  /** The user just said they may copy the platform links of this request. */
  rightsConfirmed?: true;
  /** The request names a change of the words, and no helper model could say whether it is one. */
  wordsUnread?: true;
};

/** A request made exact: formats named, defaults chosen and said. */
export type FilePlan = {
  formats: FileFormat[];
  ops: FileOp[];
  sources: FileRef[];
  /** What the sources say is to change too: no operation covers that. */
  rewords?: true;
  /** The text of a scan is to become selectable; the page keeps its look. */
  searchable?: true;
  /** Sentences that name the defaults taken for the user. */
  notes: string[];
};

export type FileTurnFailure = {
  errorCode: FileErrorCode;
  errorParams?: Record<string, string | number>;
};

/** The two things the attached-app rule reads; publish time has the message but no reading yet. */
export type AppTurnRequest = Pick<FileTurnRequest, 'messages' | 'turnIntent'>;
