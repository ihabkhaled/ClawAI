import { PATH_METADATA } from '@nestjs/common/constants';
import { CachedSettingsReader } from '@claw/shared-settings';

import { ChatExecutionManager } from '../../chat-messages/managers/chat-execution.manager';
import { MediaToolLoopManager } from '../../chat-messages/managers/media-tool-loop.manager';
import { RuntimeV2LoopManager } from '../../chat-messages/managers/runtime-v2-loop.manager';
import { VideoStoryRefundManager } from '../../chat-messages/managers/video-story-refund.manager';
import { GenerationConcurrencyService } from '../../chat-messages/services/generation-concurrency.service';
import { ChatMessagesModule } from '../../chat-messages/chat-messages.module';
import { PromptLibraryService } from '../../prompt-library/services/prompt-library.service';
import { PromptLibraryModule } from '../../prompt-library/prompt-library.module';
import { AdminTunableSettingsController } from '../controllers/admin-tunable-settings.controller';
import { TunableSettingsModule } from '../tunable-settings.module';

const paramTypes = (target: object): unknown[] =>
  (Reflect.getMetadata('design:paramtypes', target) as unknown[] | undefined) ?? [];
const importsOf = (module: object): unknown[] =>
  (Reflect.getMetadata('imports', module) as unknown[] | undefined) ?? [];

// An @Optional() injection of a class that Nest cannot see resolves to undefined with no error, and a manager
// that "reads the registry" would then serve the defaults for ever. These pin that the reader really is injected.
describe('the settings reader is wired into every service that reads a chat key', () => {
  it.each([
    ['GenerationConcurrencyService', GenerationConcurrencyService, 1],
    ['PromptLibraryService', PromptLibraryService, 1],
    ['MediaToolLoopManager', MediaToolLoopManager, 4],
    ['RuntimeV2LoopManager', RuntimeV2LoopManager, 8],
    ['ChatExecutionManager', ChatExecutionManager, 22],
    ['VideoStoryRefundManager', VideoStoryRefundManager, 1],
  ])('%s takes CachedSettingsReader as a class token at parameter %i', (_name, target, index) => {
    expect(paramTypes(target)[index]).toBe(CachedSettingsReader);
  });

  it('imports the settings module wherever a reader is injected', () => {
    expect(importsOf(ChatMessagesModule)).toContain(TunableSettingsModule);
    expect(importsOf(PromptLibraryModule)).toContain(TunableSettingsModule);
  });

  it('exports the reader and serves the admin API from /admin/chat/tunable-settings', () => {
    expect(Reflect.getMetadata('exports', TunableSettingsModule)).toEqual([CachedSettingsReader]);
    expect(Reflect.getMetadata('controllers', TunableSettingsModule)).toEqual([
      AdminTunableSettingsController,
    ]);
    expect(Reflect.getMetadata(PATH_METADATA, AdminTunableSettingsController)).toBe(
      'admin/chat/tunable-settings',
    );
  });
});
