import 'reflect-metadata';

import { HighlightStage } from '@claw/shared-types';
import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_CLIP_STORE_PORT,
  HIGHLIGHT_FENCED_WRITER,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightRenderModule } from '../highlight-render.module';

// The real Nest graph of the render module, with and without the ports of the other packages.

const register = vi.fn();
const PORTS = [
  HIGHLIGHT_FENCED_WRITER,
  HIGHLIGHT_CHARGE_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_CLIP_STORE_PORT,
];

function infrastructure(tokens: readonly symbol[]) {
  @Global()
  @Module({
    providers: [
      { provide: PrismaService, useValue: {} },
      { provide: HIGHLIGHT_STAGE_REGISTRY, useValue: { register } },
      ...tokens.map((token) => ({ provide: token, useValue: {} })),
    ],
    exports: [PrismaService, HIGHLIGHT_STAGE_REGISTRY, ...tokens],
  })
  class InfrastructureStubModule {}
  return InfrastructureStubModule;
}

async function boot(tokens: readonly symbol[]): Promise<void> {
  const moduleRef = await Test.createTestingModule({
    imports: [infrastructure(tokens), HighlightRenderModule],
  }).compile();
  await moduleRef.init();
  await moduleRef.close();
}

beforeEach(() => {
  register.mockClear();
});

describe('the render module', () => {
  it('registers the RENDER stage when every port exists', async () => {
    await boot(PORTS);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register.mock.calls[0]![0]).toMatchObject({ stage: HighlightStage.RENDER });
  });

  it.each(PORTS.map((port) => [port.description, port] as const))(
    'still boots without %s, and does not register',
    async (_name, missing) => {
      await boot(PORTS.filter((port) => port !== missing));
      expect(register).not.toHaveBeenCalled();
    },
  );
});
