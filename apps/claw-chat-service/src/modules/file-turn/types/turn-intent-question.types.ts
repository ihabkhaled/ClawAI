import type { FileManifestPayload } from '@claw/shared-types';

import type { PreviousTurnKind } from '../../chat-messages/types/turn-intent.types';

/** Body of routing-service `POST internal/routing/turn-intent`. */
export type TurnIntentQuestion = {
  userId: string;
  threadId?: string;
  /** Passwords already replaced by `SECRET_n`. */
  message: string;
  previousTurnKind?: PreviousTurnKind;
  attachmentMimeTypes?: string[];
  localOnly?: boolean;
  fileManifest: FileManifestPayload;
};
