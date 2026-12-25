import type { FileManifestPayload } from '@claw/shared-types';

import type { AttachmentModalityFields } from './attachment-modality.types';

/** What `message.created` says about a turn besides its text and plan. */
export type CreatedTurnFields = AttachmentModalityFields & {
  previousTurnKind?: PreviousTurnKind;
  fileManifest?: FileManifestPayload;
  /** The work was handed to an app attached to the message: routing starts no generator. */
  attachedAppTurn?: true;
};

/** What the latest assistant answer in the thread was; routing reads it as `previousTurnKind` (ADR-218). */
export type PreviousTurnKind = 'TEXT' | 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';

/** A stored row as the previous-turn reading needs it. */
export type TurnRow = { role: string; metadata?: unknown };

/** The user turn whose previous answer is read (a new, regenerated or edited turn). */
export type PreviousTurnAnchor = { id: string; threadId: string; createdAt: Date };
