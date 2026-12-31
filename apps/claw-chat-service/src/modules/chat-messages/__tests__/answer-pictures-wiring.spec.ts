import { CachedSettingsReader } from '@claw/shared-settings';
import { describe, expect, it } from 'vitest';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ChatMessagesModule } from '../chat-messages.module';
import { AnswerPicturesController } from '../controllers/answer-pictures.controller';
import { ChatMessagesController } from '../controllers/chat-messages.controller';
import { AnswerPicturesManager } from '../managers/answer-pictures.manager';
import { PictureCheckManager } from '../managers/picture-check.manager';
import { AnswerPicturesRepository } from '../repositories/answer-pictures.repository';
import { AnswerPicturesService } from '../services/answer-pictures.service';

const listed = (key: string): unknown[] =>
  Reflect.getMetadata(key, ChatMessagesModule) as unknown[];

describe('picture cards wiring', () => {
  it.each([
    AnswerPicturesController,
    AnswerPicturesService,
    AnswerPicturesManager,
    PictureCheckManager,
    AnswerPicturesRepository,
  ])('the module can build %p', (type) => {
    const fromElsewhere: unknown[] = [CachedSettingsReader, PrismaService];
    const needs = Reflect.getMetadata('design:paramtypes', type) as unknown[];
    expect(needs.length).toBeGreaterThan(0);
    for (const need of needs) {
      expect([...listed('providers'), ...fromElsewhere]).toContain(need);
    }
  });

  it('its routes come before the ones that take any message id', () => {
    const controllers = listed('controllers');
    expect(controllers.indexOf(AnswerPicturesController)).toBeGreaterThanOrEqual(0);
    expect(controllers.indexOf(AnswerPicturesController)).toBeLessThan(
      controllers.indexOf(ChatMessagesController),
    );
  });
});
