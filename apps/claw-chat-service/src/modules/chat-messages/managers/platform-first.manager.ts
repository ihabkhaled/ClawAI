import { Injectable } from '@nestjs/common';
import { FileAction, type FileIntent } from '@claw/shared-types';

import { latestUserMessage } from '../../file-turn/utilities/file-candidates.utility';
import type { FileTurnRequest } from '../../file-turn/types/file-turn.types';
import {
  bringsOwnSource,
  documentWish,
  fileStepsAside,
  lastTurnUsedPlatform,
  namesPlatform,
  platformCue,
} from '../utilities/platform-first.utility';
import { PlatformNeedManager } from './platform-need.manager';

/**
 * File work steps aside for a connected platform (rule 59: one decision for every chat surface). "Add a file to
 * the repo and commit", "edit that file" and "delete b.txt" after a GitHub turn are the platform's job, not the
 * document maker's. Decided from routing's own reading of the turn (no extra model call) plus the user's
 * connected platforms from the short plugin-service cache; no connected platform means no call at all.
 */
@Injectable()
export class PlatformFirstManager {
  constructor(private readonly platforms: PlatformNeedManager) {}

  /** True when this turn belongs to a connected platform's tools. Never throws: any doubt keeps file work. */
  async stepsAside(request: FileTurnRequest, intent: FileIntent): Promise<boolean> {
    const latest = latestUserMessage(request.messages);
    if (latest === undefined || intent.action === FileAction.ANSWER_ONLY) return false;
    const wish = documentWish(intent);
    if (wish === 'DOCUMENT' || bringsOwnSource(intent, latest)) return false;
    try {
      const connected = await this.platforms.connected(request.userId, request.threadId);
      return fileStepsAside({
        wish,
        hasConnected: connected.length > 0,
        ownSource: false,
        cue: platformCue(latest.content, wish),
        named: namesPlatform(latest.content, connected),
        continues: lastTurnUsedPlatform(request.messages, connected),
      });
    } catch {
      return false;
    }
  }
}
