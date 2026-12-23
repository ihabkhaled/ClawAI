import { Injectable } from '@nestjs/common';
import type { TurnIntentRequestDto } from '../dto/turn-intent-request.dto';
import { TurnIntentManager } from '../managers/turn-intent.manager';
import type { TurnIntentReading } from '../types/file-understanding.types';
import { parseFileManifest } from '../utilities/file-manifest.utility';
import { hasAttachedImageMime } from '@claw/shared-utilities';
import {
  modelTurnIntentPayload,
  parsePreviousTurnKind,
  wordsTurnIntentPayload,
} from '../utilities/turn-intent.utility';

/**
 * The turn intent on request, for the chat surfaces that call several models themselves and so never
 * publish `message.created` (rules/59). Same classifier, gate, wallet and no-model reading as a chat
 * turn; it picks no model.
 */
@Injectable()
export class TurnIntentService {
  constructor(private readonly turnIntent: TurnIntentManager) {}

  async read(request: TurnIntentRequestDto): Promise<TurnIntentReading> {
    const previousTurnKind = parsePreviousTurnKind(request.previousTurnKind);
    const fileManifest = parseFileManifest(request.fileManifest);
    const { message, userId, threadId, attachmentMimeTypes } = request;
    const answer =
      request.localOnly === true
        ? null
        : await this.turnIntent.classify({
            message,
            userId,
            threadId,
            previousTurnKind,
            attachmentMimeTypes,
            fileManifest,
          });
    if (answer !== null) {
      const hasImage = hasAttachedImageMime(attachmentMimeTypes);
      return { turnIntent: modelTurnIntentPayload(answer, hasImage) };
    }
    const file =
      fileManifest === undefined
        ? null
        : this.turnIntent.fallback({ message, manifest: fileManifest, previousTurnKind });
    return {
      turnIntent:
        file === null || fileManifest === undefined
          ? null
          : wordsTurnIntentPayload(file, fileManifest),
    };
  }
}
