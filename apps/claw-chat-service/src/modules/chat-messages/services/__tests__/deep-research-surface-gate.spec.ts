import { Permission } from '@claw/shared-types';
import { describe, expect, it, vi } from 'vitest';

import { ResearchMode } from '../../../../common/enums/research-mode.enum';
import { DeepResearchSurfaceKind } from '../../enums/deep-research-surface-kind.enum';
import { ChatMessagesService } from '../chat-messages.service';

// Deep research is not part of the plan's research unlock: auth-service decides count, credit and price when the job is
// admitted. Compare and the labs must gate it as normal chat does: the permission only.
type Gates = {
  gateOrchestrationResearch: (userId: string, mode: ResearchMode, turn: object) => Promise<unknown>;
  assertCompareAccess: (userId: string, dto: object) => Promise<unknown>;
  startDeepSurface: (kind: string, userId: string, request: object) => Promise<unknown>;
  deepSurfaceTopic: () => Promise<string>;
};

function build() {
  const access = {
    assertCanSendMessage: vi.fn().mockResolvedValue({}),
    assertResearchAccess: vi.fn().mockRejectedValue(new Error('PLAN_FEATURE_DISABLED')),
  };
  const run = { start: vi.fn().mockResolvedValue({ jobId: 'j1' }) };
  const service = Object.assign(Object.create(ChatMessagesService.prototype) as Gates, {
    accessControlService: access,
    deepSurfaceRun: run,
    deepSurfaceTopic: () => Promise.resolve('topic'),
  });
  return { service, access, run };
}

const dto = { researchMode: ResearchMode.DEEP_RESEARCH, content: 'q', models: [] };

describe('Deep research from Compare and the labs', () => {
  it('passes the lab research gate on the permission alone', async () => {
    const t = build();

    await expect(
      t.service.gateOrchestrationResearch('u1', ResearchMode.DEEP_RESEARCH, {}),
    ).resolves.toBe(ResearchMode.DEEP_RESEARCH);
    expect(t.access.assertCanSendMessage).toHaveBeenCalledWith('u1', {
      requirePermission: Permission.RESEARCH_USE,
    });
    expect(t.access.assertResearchAccess).not.toHaveBeenCalled();
  });

  it('does not ask Compare for the plan research switch, and still asks the permission', async () => {
    const t = build();

    await t.service.assertCompareAccess('u1', dto);

    expect(t.access.assertCanSendMessage).toHaveBeenNthCalledWith(1, 'u1', {
      requireFeature: ['allowCompareMode'],
    });
    expect(t.access.assertCanSendMessage).toHaveBeenCalledWith('u1', {
      requirePermission: Permission.RESEARCH_USE,
    });
  });

  it('starts the surface job without the plan research switch', async () => {
    const t = build();

    await expect(
      t.service.startDeepSurface(DeepResearchSurfaceKind.COMPARE, 'u1', dto),
    ).resolves.toEqual({ jobId: 'j1' });
    expect(t.access.assertResearchAccess).not.toHaveBeenCalled();
  });
});
