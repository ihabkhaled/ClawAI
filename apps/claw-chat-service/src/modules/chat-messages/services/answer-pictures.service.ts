import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { EntityNotFoundException } from '../../../common/errors';
import { type ChatMessage, MessageRole } from '../../../generated/prisma';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  ANSWER_PICTURES_WORKING,
  NO_ANSWER_PICTURES,
} from '../constants/answer-pictures.constants';
import { HELPER_VISION_PLAN_FEATURE } from '../constants/plan-feature-refusal.constants';
import { AnswerPicturesState } from '../enums/answer-pictures-state.enum';
import { AnswerPicturesManager } from '../managers/answer-pictures.manager';
import { PictureCheckManager } from '../managers/picture-check.manager';
import { AnswerPicturesRepository } from '../repositories/answer-pictures.repository';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import type {
  AnswerPicturesRequest,
  AnswerPicturesResponse,
  AnswerPicturesSettings,
} from '../types/answer-pictures.types';
import { pictureSources, storedAnswerPictures } from '../utilities/answer-pictures.utility';
import { isLocalOnlyMode } from '../utilities/local-only-turn.utility';
import { AccessControlService } from './access-control.service';

/**
 * Picture cards of a stored answer (ADR-359). The web asks when it shows a fresh answer with sources; the
 * first ask starts the work and later ones read how it stands, so the answer itself never waits. Every chat
 * surface stores its sources the same way (ADR-348), so one route serves all of them.
 */
@Injectable()
export class AnswerPicturesService {
  private readonly logger = new Logger(AnswerPicturesService.name);

  constructor(
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly repository: AnswerPicturesRepository,
    private readonly manager: AnswerPicturesManager,
    private readonly check: PictureCheckManager,
    private readonly accessControl: AccessControlService,
    private readonly settings: CachedSettingsReader,
  ) {}

  publicSettings(): AnswerPicturesSettings {
    return {
      enabled: readChatSetting(this.settings, chatSettingsRegistry.settings.answerPicturesEnabled),
      windowMinutes: readChatSetting(
        this.settings,
        chatSettingsRegistry.settings.answerPicturesWindowMinutes,
      ),
      workMaxSeconds: this.workMaxSeconds(),
    };
  }

  async open({ messageId, userId }: AnswerPicturesRequest): Promise<AnswerPicturesResponse> {
    const message = await this.messages.findById(messageId);
    const thread = message === null ? null : await this.threads.findById(message.threadId);
    // One answer for "no such message" and "someone else's".
    if (message === null || thread?.userId !== userId) {
      throw new EntityNotFoundException('ChatMessage', messageId);
    }
    // Off hides the cards already made as well.
    if (!readChatSetting(this.settings, chatSettingsRegistry.settings.answerPicturesEnabled)) {
      return NO_ANSWER_PICTURES;
    }
    const now = Date.now();
    const staleBefore = now - this.workMaxSeconds() * 1000;
    const known = this.known(message, staleBefore);
    if (known !== null) {
      return known;
    }
    // A local-only chat sends nothing out: no website is asked and no cloud model looks.
    const isLocal = isLocalOnlyMode(thread.routingMode) || isLocalOnlyMode(message.routingMode);
    return isLocal || !this.isFreshAnswer(message, now)
      ? NO_ANSWER_PICTURES
      : this.start(message, userId, now, staleBefore);
  }

  private workMaxSeconds(): number {
    return readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.answerPicturesWorkMaxSeconds,
    );
  }

  /** What the message already says; null when no run was started, or the one started was lost. */
  private known(message: ChatMessage, staleBefore: number): AnswerPicturesResponse | null {
    const stored = storedAnswerPictures(message.metadata);
    switch (stored?.state) {
      case AnswerPicturesState.READY:
        return { state: stored.state, items: stored.items };
      case AnswerPicturesState.NONE:
        return NO_ANSWER_PICTURES;
      case AnswerPicturesState.WORKING:
        return stored.startedAtMs >= staleBefore ? ANSWER_PICTURES_WORKING : null;
      default:
        return null;
    }
  }

  private isFreshAnswer(message: ChatMessage, now: number): boolean {
    const windowMs =
      readChatSetting(this.settings, chatSettingsRegistry.settings.answerPicturesWindowMinutes) *
      60_000;
    return message.role === MessageRole.ASSISTANT && now - message.createdAt.getTime() <= windowMs;
  }

  private async start(
    message: ChatMessage,
    userId: string,
    now: number,
    staleBefore: number,
  ): Promise<AnswerPicturesResponse> {
    const sources = pictureSources(message);
    if (sources.length === 0 || !(await this.isOnPlan(userId))) {
      return NO_ANSWER_PICTURES;
    }
    const models = await this.check.models();
    if (models.length === 0) {
      this.logger.warn('start: no helper model that can see, so no picture can be checked');
      return NO_ANSWER_PICTURES;
    }
    const token = randomUUID();
    if (await this.repository.claim(message.id, token, now, staleBefore)) {
      // Not awaited: `build` handles its own failures and the web asks again.
      void this.manager.build({ messageId: message.id, userId, token, sources }, models);
    }
    return ANSWER_PICTURES_WORKING;
  }

  /** Helper vision is a plan feature; when the plan cannot be read there is no paid call. */
  private async isOnPlan(userId: string): Promise<boolean> {
    try {
      return await this.accessControl.hasPlanFeatureFor(userId, HELPER_VISION_PLAN_FEATURE);
    } catch {
      this.logger.warn('isOnPlan: the plan could not be read, so no pictures');
      return false;
    }
  }
}
