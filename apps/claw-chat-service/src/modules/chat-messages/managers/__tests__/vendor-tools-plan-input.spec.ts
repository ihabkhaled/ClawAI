// The credit hold once counted a vendor tool's fee as prompt tokens, so on a cheap model one code container alone
// passed a Pro plan's 128,000-token input limit (live, 1.336.0: 190,732 on gpt-5.4-nano). The fee is money now; only
// the results count against the limit.
import { vi } from 'vitest';

import { ChatSurface } from '../../../../common/enums/chat-surface.enum';
import { PaygSurface } from '@claw/shared-types';
import type { AccessControlService } from '../../services/access-control.service';
import type { AssembledContext } from '../../types/context.types';
import {
  heldVendorToolCost,
  heldVendorToolTokens,
} from '../../utilities/vendor-tools-turn.utility';
import { VendorToolsManager } from '../vendor-tools.manager';

vi.mock('../../clients/vendor-tool-rates.client', () => ({
  VendorToolRatesClient: class {
    async read(): Promise<unknown> {
      return {
        inputPerMillionMicroUsd: 200_000,
        rates: { searchCallMicroUsd: 10_000, codeRunMicroUsd: 30_000 },
      };
    }
  },
}));

/** The live turn: own research already ran, so only code execution is left to offer. */
const context = (): AssembledContext =>
  ({
    userId: 'u1',
    ownSearchRan: true,
    threadMessages: [],
    fileContents: [],
    researchEvidence: [],
    tokenBudget: 96_000,
    modelBudget: { systemOverheadTokens: 28_000, toolOverheadTokens: 0 },
    conversationManifest: { estimatedInputTokens: 732 },
  }) as unknown as AssembledContext;

const managerFor = (limit: number | null): VendorToolsManager =>
  new VendorToolsManager(
    {
      entitlementsFor: async () => ({
        plan: { slug: 'pro', isTrialExpired: false },
        paygWallet: null,
      }),
      agentInputTokenLimit: async () => limit,
    } as unknown as AccessControlService,
    undefined,
  );

const holdOn = async (
  surface: ChatSurface,
  limit: number | null,
): Promise<{ tokens: number; toolCostMicroUsd?: number }> => {
  const options = await managerFor(limit).apply({
    provider: 'OPENAI',
    model: 'gpt-5.4-nano',
    surface,
    context: context(),
    options: undefined,
    paygSurface: surface === ChatSurface.COMPARE ? PaygSurface.COMPARE : PaygSurface.CHAT,
  });
  return { tokens: heldVendorToolTokens(options), ...heldVendorToolCost(options) };
};

describe('vendor tools and the plan input limit', () => {
  // 2 code runs x 6000 result tokens; one OpenAI container session, 30,000 micro-USD, held as money.
  const offered = { tokens: 12_000, toolCostMicroUsd: 30_000 };

  it.each([
    [ChatSurface.CHAT, 128_000, offered],
    [ChatSurface.COMPARE, 128_000, offered],
    // Results that do not fit beside the prompt still leave the tool out, fee and all.
    [ChatSurface.CHAT, 40_000, { tokens: 0 }],
    [ChatSurface.COMPARE, 40_000, { tokens: 0 }],
    // null is what the access check answers for no limit, an administrator and a local model.
    [ChatSurface.CHAT, null, offered],
    [ChatSurface.COMPARE, null, offered],
  ])('%s with limit %s holds %o', async (surface, limit, held) => {
    await expect(holdOn(surface, limit)).resolves.toEqual(held);
  });
});
