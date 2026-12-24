import type { Page } from '@playwright/test';

import { AUTHORIZE_URL, json } from './plugin-mock-common';

/**
 * What the connect and consent cards read and write, answered here (K5 proof kit): `/plugins/connect-requests`,
 * `/plugins/consent-requests`, the message send and the message list. No provider is called, no account touched.
 */
export const CONNECT_ID = '0a1b2c3d-0000-4000-8000-000000000001';
export const CONSENT_ID = '0a1b2c3d-0000-4000-8000-000000000002';

/** What `GET /plugins/connect-requests/timing` answers: fast polls at first, then slower; a finished card lingers briefly. */
export const CARD_TIMING = {
  pollFastMs: 500,
  pollSlowMs: 1_000,
  pollFastWindowMs: 5_000,
  pollMaxMs: 300_000,
  lingerMs: 1_500,
  closeDelayMs: 500,
};

export type Decision = { id: string; body: Record<string, unknown> };

export type Mock = {
  connectPending: Array<Record<string, unknown>>;
  consentPending: Array<Record<string, unknown>>;
  connectDecisions: Decision[];
  consentDecisions: Decision[];
  sent: Array<Record<string, unknown>>;
  messages: Array<Record<string, unknown>>;
  /** What the decision route answers for CONNECT. */
  connectAnswer: Record<string, unknown>;
};

export const inMinutes = (minutes: number): string =>
  new Date(Date.now() + minutes * 60_000).toISOString();

export const connectRequest = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: CONNECT_ID,
  slug: 'fake-vendor',
  name: 'Fake Vendor',
  iconKey: 'plug',
  authKind: 'OAUTH2_PKCE',
  reason: 'NEEDS_ACCOUNT',
  status: 'PENDING',
  conversationId: null,
  messageId: null,
  expiresAt: inMinutes(10),
  options: { notNow: true, neverSuggest: true },
  ...over,
});

export const consentRequest = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: CONSENT_ID,
  pluginSlug: 'fake-vendor',
  pluginName: 'Fake Vendor',
  toolName: 'create_item',
  toolTitle: 'Create an item',
  riskLevel: 'WRITE',
  conversationId: null,
  messageId: null,
  argsPreview: '{"title":"Buy milk"}',
  reason: 'REQUIRED_FIRST_USE',
  status: 'PENDING',
  choice: null,
  createdAt: new Date().toISOString(),
  expiresAt: inMinutes(2),
  decidedAt: null,
  options: { allowChat: true, always: true },
  ...over,
});

export function message(id: string, role: string, content: string): Record<string, unknown> {
  return {
    id,
    threadId: 'x',
    role,
    content,
    provider: null,
    model: null,
    routingMode: null,
    routerModel: null,
    usedFallback: false,
    inputTokens: null,
    outputTokens: null,
    feedback: null,
    latencyMs: null,
    metadata: null,
    createdAt: new Date().toISOString(),
  };
}

/** Answers every call the cards and the send make. `mock` is read on each request. */
export async function mockNetwork(page: Page, threadId: string, mock: Mock): Promise<void> {
  await page.route('**/api/v1/plugins/connect-requests**', (route) => {
    const request = route.request();
    // The admin timings of the card (how often to ask, how long a finished card stays): its own route.
    if (request.method() === 'GET' && new URL(request.url()).pathname.endsWith('/timing')) {
      return json(route, CARD_TIMING);
    }
    if (request.method() === 'GET') {
      return json(route, mock.connectPending);
    }
    const id = decodeURIComponent(
      request.url().split('/connect-requests/')[1]?.split('/')[0] ?? '',
    );
    const body = request.postDataJSON() as Record<string, unknown>;
    mock.connectDecisions.push({ id, body });
    if (body['choice'] === 'CONNECT') {
      return json(route, mock.connectAnswer);
    }
    mock.connectPending = [];
    return json(route, { state: 'DECLINED' });
  });
  await page.route('**/api/v1/plugins/consent-requests**', (route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      return json(route, mock.consentPending);
    }
    const id = decodeURIComponent(
      request.url().split('/consent-requests/')[1]?.split('/')[0] ?? '',
    );
    const body = request.postDataJSON() as Record<string, unknown>;
    mock.consentDecisions.push({ id, body });
    mock.consentPending = [];
    return json(route, { ...consentRequest(), status: 'APPROVED', choice: body['choice'] });
  });
  await page.route('**/api/v1/plugins/chat-grants**', (route) => json(route, []));
  await page.route('**/api/v1/chat-messages', async (route) => {
    if (route.request().method() !== 'POST') {
      return route.fallback();
    }
    const body = route.request().postDataJSON() as Record<string, unknown>;
    mock.sent.push(body);
    // Only the user's message exists, so the page keeps waiting for the answer and the cards stay mounted.
    mock.messages = [message('m-user', 'USER', String(body['content']))];
    return json(route, mock.messages[0], 201);
  });
  await page.route(`**/api/v1/chat-messages/thread/${threadId}**`, (route) =>
    json(route, {
      data: mock.messages,
      meta: { total: mock.messages.length, limit: 50, nextBefore: null },
    }),
  );
}

export const fresh = (over: Partial<Mock> = {}): Mock => ({
  connectPending: [],
  consentPending: [],
  connectDecisions: [],
  consentDecisions: [],
  sent: [],
  messages: [],
  connectAnswer: { state: 'PENDING', installId: 'inst-1', authorizeUrl: AUTHORIZE_URL },
  ...over,
});
