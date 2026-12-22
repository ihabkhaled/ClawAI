import { CachedSettingsReader } from '@claw/shared-settings';
import { type DeliverFileResponse, LinkFileResultCode } from '@claw/shared-types';
import { Test } from '@nestjs/testing';
import { describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { FileRenderClient } from '../clients/file-render.client';
import { GeneratedAssetClient } from '../clients/generated-asset.client';
import { LinkFileClient } from '../clients/link-file.client';
import { LINK_FILE_REPLIES } from '../constants/link-file-replies.constants';
import { ConsensusExecutionManager } from '../managers/consensus-execution.manager';
import { EscalationChainManager } from '../managers/escalation-chain.manager';
import { LinkFileTurnManager } from '../managers/link-file-turn.manager';
import { ParallelExecutionManager } from '../managers/parallel-execution.manager';
import { SurfaceFileTurnManager } from '../managers/surface-file-turn.manager';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { AccessControlService } from '../services/access-control.service';
import { ChatMessagesService } from '../services/chat-messages.service';
import { ChatStreamService } from '../services/chat-stream.service';
import { ResearchGateService } from '../services/research-gate.service';
import { parseLinkPlan } from '../utilities/link-file-planner.utility';
import { runWithDeepResearchSources } from '../utilities/deep-research-surface-scope.utility';

/**
 * Rule 59: Compare, Consensus and Escalation run the same linked or attached file step as normal
 * chat (ADR-315). A file request is answered once by the platform and no lane runs.
 */
const LINK = 'https://claw-ai.co/_next/image?url=%2Fclaw-hero.png&w=640&q=75';
const two = [
  { provider: 'GEMINI', model: 'model-a' },
  { provider: 'OPENAI', model: 'model-b' },
];

type Surface = {
  name: string;
  manager: unknown;
  method: string;
  send: (service: ChatMessagesService, body: Record<string, unknown>) => Promise<unknown>;
  body: (content: string) => Record<string, unknown>;
};

const surfaces: Surface[] = [
  {
    name: 'Compare',
    manager: ParallelExecutionManager,
    method: 'executeParallel',
    send: (s, b) => s.createParallelMessage('u1', b as never, 'token'),
    body: (content) => ({ content, models: two }),
  },
  {
    name: 'Consensus',
    manager: ConsensusExecutionManager,
    method: 'executeConsensus',
    send: (s, b) => s.createConsensusMessage('u1', b as never, 'token'),
    body: (content) => ({ content, models: two }),
  },
  {
    name: 'Escalation',
    manager: EscalationChainManager,
    method: 'executeEscalationChain',
    send: (s, b) => s.createEscalationChainMessage('u1', b as never, 'token'),
    body: (content) => ({
      content,
      chain: two.map((step) => ({ ...step, researchMode: ResearchMode.NONE })),
    }),
  },
];

const delivered: DeliverFileResponse = {
  code: LinkFileResultCode.DELIVERED,
  sourceName: 'claw-hero.png',
  output: { fileId: 'out-1', filename: 'claw-hero.png', mimeType: 'image/png', sizeBytes: 9 },
};

function inertDouble(): object {
  return new Proxy(
    {},
    {
      get: (_target, property) =>
        property === 'then' ? undefined : vi.fn().mockResolvedValue(undefined),
    },
  );
}

async function build(
  surface: Surface,
  plan: Record<string, unknown> | null,
  options: { history?: unknown[]; result?: DeliverFileResponse } = {},
) {
  const run = vi.fn().mockResolvedValue({ messageId: 'ran', threadId: 't9' });
  const deliver = vi.fn().mockResolvedValue(options.result ?? delivered);
  const askPlanner = vi.fn(async () =>
    plan === null ? null : parseLinkPlan(JSON.stringify(plan)),
  );
  const create = vi.fn(async (row: Record<string, unknown>) => ({
    id: `m-${String(row['role'])}`,
  }));
  const emitCompletion = vi.fn();
  const reference = await Test.createTestingModule({
    providers: [
      ChatMessagesService,
      SurfaceFileTurnManager,
      LinkFileTurnManager,
      { provide: surface.manager as never, useValue: { [surface.method]: run } },
      { provide: LinkFileClient, useValue: { deliver } },
      { provide: FileRenderClient, useValue: {} },
      { provide: GeneratedAssetClient, useValue: {} },
      { provide: ResearchGateService, useValue: { askPlanner } },
      { provide: CachedSettingsReader, useValue: { get: (d: { default: unknown }) => d.default } },
      { provide: ChatStreamService, useValue: { emitCompletion } },
      {
        provide: ChatThreadsRepository,
        useValue: {
          findById: vi.fn(async () => null),
          create: vi.fn(async () => ({ id: 't9', userId: 'u1' })),
          update: vi.fn(async () => ({})),
        },
      },
      {
        provide: ChatMessagesRepository,
        useValue: {
          countUserMessagesToday: vi.fn(async () => 0),
          // Newest first, as the repository returns it.
          findRecentByThreadId: vi.fn(async () => options.history ?? []),
          create,
        },
      },
      {
        provide: AccessControlService,
        useValue: {
          assertCanSendMessage: vi.fn(async () => null),
          assertResearchAccess: vi.fn(async () => {}),
          hasResearchAccess: vi.fn(async () => true),
          assertCanUseLabModel: vi.fn(async () => {}),
        },
      },
    ],
  })
    .useMocker(() => inertDouble())
    .compile();
  const service = reference.get(ChatMessagesService);
  const send = (content: string) => surface.send(service, surface.body(content));
  return { send, run, deliver, askPlanner, create, emitCompletion };
}

const PNG = { action: 'DELIVER', source: 'LINK', format: 'png', language: 'en' };

describe.each(surfaces)('a file request on $name', (surface) => {
  it('hands back the file once and runs no model', async () => {
    const { send, run, deliver, create, emitCompletion } = await build(surface, PNG);

    const answer = await send(`${LINK} give me this image as png`);

    expect(answer).toMatchObject({ fileAnswer: true, threadId: 't9', messageId: 'm-USER' });
    expect(run).not.toHaveBeenCalled();
    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ url: LINK, format: 'png' });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls.at(1)?.at(0)).toMatchObject({
      role: 'ASSISTANT',
      provider: 'CLAW',
      content: LINK_FILE_REPLIES.en.delivered.replace('{name}', 'claw-hero.png'),
      metadata: { deliveredFileIds: ['out-1'], linkFile: { code: 'DELIVERED' } },
    });
    expect(emitCompletion).toHaveBeenCalledWith('t9', 'CLAW', 'link-file');
  });

  it('reads a bare follow-up against the earlier file in the thread', async () => {
    const earlier = { role: 'USER', content: 'mine', metadata: { fileIds: ['up-1'] } };
    const { send, run, deliver } = await build(surface, PNG, { history: [earlier] });

    await send('png please');

    expect(deliver.mock.calls.at(0)?.at(0)).toMatchObject({ fileId: 'up-1' });
    expect(run).not.toHaveBeenCalled();
  });

  it('says a refusal plainly and still runs no model', async () => {
    const { send, run, create } = await build(surface, PNG, {
      result: { code: LinkFileResultCode.BLOCKED_ADDRESS, sourceName: '' },
    });

    await send('http://127.0.0.1/a.png give me this');

    expect(run).not.toHaveBeenCalled();
    expect(create.mock.calls.at(1)?.at(0)).toMatchObject({
      content: LINK_FILE_REPLIES.en.BLOCKED_ADDRESS,
    });
  });

  it.each([
    ['a question about the link', `${LINK} what is in this picture?`, { action: 'NONE' }],
    ['a question with no link', 'compare tea and coffee', PNG],
    ['a thank-you with an emoji only', '🙏', PNG],
  ])('%s runs the models as before', async (_label, content, plan) => {
    const { send, run, deliver, create } = await build(surface, plan);

    const answer = await send(content);

    expect(run).toHaveBeenCalledOnce();
    expect(deliver).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
    expect(answer).not.toHaveProperty('fileAnswer');
  });

  it('a run made from Deep research sources never turns into a file send', async () => {
    const { send, run, askPlanner } = await build(surface, PNG);

    await runWithDeepResearchSources({} as never, () => send(`${LINK} png`));

    expect(askPlanner).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledOnce();
  });
});
