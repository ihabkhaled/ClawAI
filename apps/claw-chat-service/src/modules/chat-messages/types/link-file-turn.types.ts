import type { FeatureReleaseReason } from '@claw/shared-entitlements';
import type {
  DeliverFileRequest,
  DeliverFileResponse,
  DeliverResize,
  LinkFileFormat,
  LinkFileResultCode,
} from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import type { LinkFileTurnAction } from '../../../common/enums';
import type { MediaKind } from '../enums/media-kind.enum';
import type { LlmResponse } from './execution.types';
import type { FilePlanLimit, FileSlot } from './file-render.types';
import type { ConfirmationLocale } from './save-to-context.types';

export type LinkReplyKey =
  | 'delivered'
  | 'rendering'
  | 'truncated'
  | 'UNSUPPORTED_FORMAT'
  | 'NO_CONTENT'
  | 'CANNOT_WRITE'
  | 'NAMED_AS_TEXT'
  | 'DEFAULT_AS_TEXT'
  | 'fromEarlier'
  | 'resized'
  | Exclude<`${LinkFileResultCode}`, 'DELIVERED' | 'RENDER_NEEDED'>;

export type LinkReplyTemplates = Readonly<Record<LinkReplyKey, string>>;

/** Something this chat made earlier, by the kind of service that keeps it. */
export type GeneratedRef = { kind: `${MediaKind}` | 'file'; id: string };

/** What the message can be about: a link written in it, a file attached to it, or an earlier one. */
export type LinkFileSources = {
  url?: string;
  fileId?: string;
  /** A file this chat generated earlier: its id is looked up when it is used. */
  generation?: GeneratedRef;
  /** True when neither is in the latest message: it points back at an earlier one. */
  fromEarlier: boolean;
};

export type LinkFilePlan = {
  action: LinkFileTurnAction;
  source: 'LINK' | 'FILE';
  /** Null when a type was named that nothing here can produce. */
  format: LinkFileFormat | null;
  /** The type as the user named it, for the refusal. */
  formatName: string;
  /** Images only: asked smaller, or sized in pixels. */
  resize?: DeliverResize;
  /** The one question to ask back, in the user's language (action ASK). */
  question?: string;
  /** Two-letter language of the message, when the planner said. */
  language?: string;
};

export type LinkFileTurnRequest = {
  userId: string;
  threadId: string;
  messages: ChatMessage[];
  /** Routing sent this turn to a file or media generator. */
  isGenerationTurn: boolean;
  /** Routing sent it to a picture or video generator. */
  isMediaTurn?: boolean;
};

export type LinkFileReply = { response: LlmResponse; metadata: Record<string, unknown> };

/** Which file type the writer path produces, or why it refuses. Never a silent .txt. */
export type WriterFormatDecision =
  | { refused: false; format: string; note?: 'NAMED_AS_TEXT' | 'DEFAULT_AS_TEXT'; named?: string }
  | { refused: true; named: string };

/** What the writer path ended with: a render job, or a reply that claims no file. */
export type WrittenFile =
  | { made: true; generationId: string; usedFallback: boolean }
  | {
      made: false;
      response: LlmResponse;
      /** Why the slot goes back; null when another service counts or releases it. */
      release: FeatureReleaseReason | null;
      /** How the try ended when the reason alone does not say it (ADR-319). */
      releaseCode?: string;
    };

/** `reservation` null: the file is only the input of a later step, which is counted itself. */
export type LinkDeliverCall = DeliverFileRequest & { reservation: FileSlot | null };

/** `planLimit` comes first: the file was not handed over because the plan allows no more. */
export type LinkDeliverAnswer = DeliverFileResponse & { planLimit?: FilePlanLimit | undefined };

/** What the reply is written from, besides file-service's result. */
export type LinkAnswerTurn = {
  userId: string;
  prompt: string;
  format: LinkFileFormat;
  locale: ConfirmationLocale;
  startedAt: number;
  fromEarlier: boolean;
  /** The allowance slot the file takes, whichever service makes it. */
  slot: FileSlot;
};

/** Where the thing to hand back is: exactly one of the three. */
export type LinkFileSource = { url?: string; fileId?: string; generation?: GeneratedRef };
