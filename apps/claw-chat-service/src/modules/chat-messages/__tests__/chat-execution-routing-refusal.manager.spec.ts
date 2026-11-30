import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import { ChatExecutionManager } from '../managers/chat-execution.manager';
import type { ContextAssemblyManager } from '../managers/context-assembly.manager';
import type { GeminiFilesApiManager } from '../managers/gemini-files-api.manager';
import type { JudgeRefereeManager } from '../managers/judge-referee.manager';
import type { QualityCheckManager } from '../managers/quality-check.manager';
import type { SearchFirstManager } from '../managers/search-first.manager';
import type { AccessControlService } from '../services/access-control.service';
import type { ChatStreamService } from '../services/chat-stream.service';
import type { LocalModelSelectionService } from '../services/local-model-selection.service';
import type { AssembledContext } from '../types/context.types';
import type { MessageRoutedData } from '../types/execution.types';
import { createFakePaygAccessControl } from './helpers/fake-payg-access-control.helper';

// Routing refuses an off-plan AUTO turn by publishing UNAVAILABLE / NONE with
// routingRefusalCode. The user has to be told it is their plan, not an outage.

const buildExecution = (): ChatExecutionManager =>
  new ChatExecutionManager(
    {} as unknown as ContextAssemblyManager,
    {} as unknown as QualityCheckManager,
    {
      setExecutionManager: vi.fn(),
      shouldActivate: vi.fn().mockReturnValue(false),
    } as unknown as JudgeRefereeManager,
    {} as unknown as ChatStreamService,
    {} as unknown as SearchFirstManager,
    createFakePaygAccessControl() as unknown as AccessControlService,
    {} as unknown as GeminiFilesApiManager,
    {} as unknown as LocalModelSelectionService,
  );

const refused = (routingRefusalCode?: string): MessageRoutedData => ({
  messageId: 'message-1',
  threadId: 'thread-1',
  selectedProvider: 'UNAVAILABLE',
  selectedModel: 'NONE',
  routingMode: 'AUTO',
  timestamp: '2026-11-30T00:00:00.000Z',
  ...(routingRefusalCode === undefined ? {} : { routingRefusalCode }),
});

const context = { userId: 'user-1' } as unknown as AssembledContext;

describe('ChatExecutionManager on a routing refusal', () => {
  it('answers a plan refusal with MODEL_NOT_ALLOWED_FOR_PLAN and 403', async () => {
    const failure = await buildExecution()
      .execute(refused('MODEL_NOT_ALLOWED_FOR_PLAN'), context)
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({ code: 'MODEL_NOT_ALLOWED_FOR_PLAN' });
    expect((failure as { getStatus: () => number }).getStatus()).toBe(HttpStatus.FORBIDDEN);
  });

  it('answers a privacy-first refusal with its own code, message and translation key', async () => {
    const failure = await buildExecution()
      .execute(refused('PRIVACY_FIRST_NO_LOCAL_MODEL'), context)
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      code: 'PRIVACY_FIRST_NO_LOCAL_MODEL',
      messageKey: 'chat.errors.privacyFirstNoLocalModel',
      message:
        'Privacy-first mode only uses models on this server, and no local model is available. Start a local model or choose another routing mode.',
    });
    expect((failure as { getStatus: () => number }).getStatus()).toBe(HttpStatus.CONFLICT);
  });

  it.each([undefined, 'SOMETHING_ELSE'])(
    'keeps NO_REACHABLE_EXECUTION_MODEL when the refusal code is %s',
    async (code) => {
      await expect(buildExecution().execute(refused(code), context)).rejects.toMatchObject({
        code: 'NO_REACHABLE_EXECUTION_MODEL',
      });
    },
  );
});
