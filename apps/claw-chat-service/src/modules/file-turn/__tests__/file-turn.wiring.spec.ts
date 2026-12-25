import { describe, expect, it } from 'vitest';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { AttachmentInfoClient } from '../../chat-messages/clients/attachment-info.client';
import { ChatMessagesModule } from '../../chat-messages/chat-messages.module';
import { ArchiveTurnManager } from '../../chat-messages/managers/archive-turn.manager';
import { LinkFileTurnManager } from '../../chat-messages/managers/link-file-turn.manager';
import { SurfaceFileTurnManager } from '../../chat-messages/managers/surface-file-turn.manager';
import { ChatMessagesService } from '../../chat-messages/services/chat-messages.service';
import { RenderedFileClient } from '../clients/rendered-file.client';
import { FileTurnController } from '../controllers/file-turn.controller';
import { FileChainManager } from '../managers/file-chain.manager';
import { FileDispatchManager } from '../managers/file-dispatch.manager';
import { FileHelperModelManager } from '../managers/file-helper-model.manager';
import { FileLibraryManager } from '../managers/file-library.manager';
import { FileMakerManager } from '../managers/file-maker.manager';
import { FileRefsManager } from '../managers/file-refs.manager';
import { FileTurnManager } from '../managers/file-turn.manager';
import { OfficeEditPlanManager } from '../managers/office-edit-plan.manager';
import { PlatformFileManager } from '../managers/platform-file.manager';
import { FileDeleteTokenStore } from '../repositories/file-delete-token.store';
import { FileDeleteAnswerService } from '../services/file-delete-answer.service';

const listed = (key: string): unknown[] =>
  (Reflect.getMetadata(key, ChatMessagesModule) as unknown[] | undefined) ?? [];
const needs = (target: object): unknown[] =>
  (Reflect.getMetadata('design:paramtypes', target) as unknown[] | undefined) ?? [];

/** From the modules ChatMessagesModule imports, or global ones. */
const ELSEWHERE = new Set<unknown>([CachedSettingsReader, RabbitMQService, RedisService]);

// An @Optional() dependency Nest cannot find is undefined with no error, and files would silently
// stop being made on every surface.
describe('the file turn is wired into the chat module', () => {
  it.each([
    FileTurnManager,
    FileRefsManager,
    FileDispatchManager,
    FileMakerManager,
    FileChainManager,
    FileHelperModelManager,
    RenderedFileClient,
    FileLibraryManager,
    PlatformFileManager,
    OfficeEditPlanManager,
    FileDeleteTokenStore,
    FileDeleteAnswerService,
    SurfaceFileTurnManager,
    ArchiveTurnManager,
    LinkFileTurnManager,
    AttachmentInfoClient,
  ])('%o and everything it needs is a provider', (target) => {
    // A port is listed as `{ provide, useClass }`: what can be injected is its token.
    const tokens = listed('providers').map((entry) =>
      typeof entry === 'object' && entry !== null ? Reflect.get(entry, 'provide') : entry,
    );
    const providers = new Set([...tokens, ...ELSEWHERE]);

    expect(providers.has(target)).toBe(true);
    for (const need of needs(target)) {
      expect(need).not.toBe(Object);
      expect(providers.has(need)).toBe(true);
    }
  });

  it('serves the delete card', () => {
    expect(listed('controllers')).toContain(FileTurnController);
  });

  it('the chat service takes the turn, its file list and the surface step by class', () => {
    const injected = (
      Reflect.getMetadata('self:properties_metadata', ChatMessagesService) as { type: unknown }[]
    ).map((property) => property.type);

    expect(injected).toEqual(
      expect.arrayContaining([FileTurnManager, FileRefsManager, SurfaceFileTurnManager]),
    );
  });
});
