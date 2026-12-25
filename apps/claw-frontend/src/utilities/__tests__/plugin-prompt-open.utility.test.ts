import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';

import { PluginAuthKind } from '@/enums/plugin-auth-kind.enum';
import { PluginConnectStatus } from '@/enums/plugin-connect-request.enum';
import { PluginConsentStatus } from '@/enums/plugin-consent-card.enum';
import { PluginRiskLevel } from '@/enums/plugin-risk-level.enum';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { PluginConnectRequestView } from '@/types/plugin-connect.types';
import type { PluginConsentRequestView } from '@/types/plugin-consent-card.types';
import {
  hasOpenPluginPrompt,
  readCardPauseMs,
  readTotalPauseMs,
} from '@/utilities/plugin-prompt-open.utility';

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const FUTURE = '2026-12-23T12:05:00.000Z';
const PAST = '2026-12-23T11:59:00.000Z';

function connectRequest(overrides: Partial<PluginConnectRequestView>): PluginConnectRequestView {
  return {
    id: 'c1',
    slug: 'example',
    name: 'Example',
    iconKey: 'plug',
    authKind: PluginAuthKind.OAuth2Pkce,
    reason: 'NEEDS_ACCOUNT',
    status: PluginConnectStatus.Pending,
    conversationId: null,
    messageId: null,
    expiresAt: FUTURE,
    ...overrides,
  };
}

function consentRequest(overrides: Partial<PluginConsentRequestView>): PluginConsentRequestView {
  return {
    id: 'k1',
    pluginSlug: 'example',
    pluginName: 'Example',
    toolName: 'send',
    toolTitle: 'Send',
    riskLevel: PluginRiskLevel.Write,
    conversationId: null,
    messageId: null,
    argsPreview: '',
    reason: '',
    status: PluginConsentStatus.Pending,
    choice: null,
    createdAt: PAST,
    expiresAt: FUTURE,
    decidedAt: null,
    options: { allowChat: true, always: true },
    ...overrides,
  };
}

describe('hasOpenPluginPrompt', () => {
  it('is false when nothing has been fetched', () => {
    expect(hasOpenPluginPrompt(new QueryClient(), NOW)).toBe(false);
  });

  it('is true for an open connect card of any conversation', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.plugins.connectPending('thread-1'), [connectRequest({})]);
    expect(hasOpenPluginPrompt(client, NOW)).toBe(true);
  });

  it('is true for an open approval card', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.plugins.consentPending('thread-1'), [consentRequest({})]);
    expect(hasOpenPluginPrompt(client, NOW)).toBe(true);
  });

  it('is false once a card is past its deadline, so a stale list cannot pause a clock forever', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.plugins.connectPending(null), [
      connectRequest({ expiresAt: PAST }),
    ]);
    client.setQueryData(queryKeys.plugins.consentPending('thread-1'), [
      consentRequest({ expiresAt: PAST }),
    ]);
    expect(hasOpenPluginPrompt(client, NOW)).toBe(false);
  });

  it('is false for a card that was answered', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.plugins.connectPending(null), [
      connectRequest({ status: PluginConnectStatus.Declined }),
    ]);
    client.setQueryData(queryKeys.plugins.consentPending('thread-1'), [
      consentRequest({ status: PluginConsentStatus.Denied }),
    ]);
    expect(hasOpenPluginPrompt(client, NOW)).toBe(false);
  });
});

describe('the card pause follows the server timing', () => {
  it('is zero until the server has answered, so nothing extra is waited', () => {
    const client = new QueryClient();
    expect(readCardPauseMs(client)).toBe(0);
    expect(readTotalPauseMs(client)).toBe(0);
  });

  it('is the admin card wait, and twice that in all', () => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.plugins.connectTiming(), {
      pollFastMs: 2000,
      pollSlowMs: 5000,
      pollFastWindowMs: 180_000,
      pollMaxMs: 900_000,
      lingerMs: 4000,
      closeDelayMs: 1500,
    });
    expect(readCardPauseMs(client)).toBe(900_000);
    expect(readTotalPauseMs(client)).toBe(1_800_000);
  });
});
