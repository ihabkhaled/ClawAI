// The real media module wired by Nest: the three ports resolve and the three stages register. Only
// what other modules provide is faked.

import { Global, Module } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { HighlightStage } from '@claw/shared-types';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_MEDIA_TOOL_PORT,
  HIGHLIGHT_MEDIA_WORKSPACE_PORT,
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_SOURCE_PROBE_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightMediaModule } from '../highlight-media.module';

const registry = { register: vi.fn(), missingStages: vi.fn(() => []) };
const outside = [
  { provide: PrismaService, useValue: {} },
  { provide: ENTITLEMENTS_ADAPTER, useValue: {} },
  { provide: HIGHLIGHT_POLICY_PORT, useValue: {} },
  { provide: HIGHLIGHT_STAGE_REGISTRY, useValue: registry },
];

@Global()
@Module({ providers: outside, exports: outside.map((provider) => provider.provide) })
class FakeOutsideModule {}

describe('HighlightMediaModule', () => {
  it('provides the three ports and registers PREFLIGHT, ACQUIRE and SCAN', async () => {
    const testing = await Test.createTestingModule({
      imports: [FakeOutsideModule, HighlightMediaModule],
    })
      // What Live's own sources providers need (policy, redis); media never calls them here.
      .useMocker(() => ({}))
      .compile();
    await testing.init();
    for (const token of [
      HIGHLIGHT_SOURCE_PROBE_PORT,
      HIGHLIGHT_MEDIA_WORKSPACE_PORT,
      HIGHLIGHT_MEDIA_TOOL_PORT,
    ]) {
      expect(testing.get(token, { strict: false })).toBeDefined();
    }
    expect(registry.register.mock.calls.map(([handler]) => handler.stage).sort()).toEqual(
      [HighlightStage.ACQUIRE, HighlightStage.PREFLIGHT, HighlightStage.SCAN].sort(),
    );
    await testing.close();
  });
});
