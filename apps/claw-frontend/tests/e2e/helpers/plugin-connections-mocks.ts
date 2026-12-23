import type { Page } from '@playwright/test';

import { AUTHORIZE_URL, json } from './plugin-mock-common';

/**
 * What the connections page reads and writes, answered here: `/plugins/connections` (list, permissions,
 * disconnect), `/plugins/installs` and `/plugins/installs/<id>/oauth/start`. No provider is called, no account touched.
 */
export type Tool = { name: string; title: string; risk: string; permission: string };

export type Mock = {
  connections: Array<Record<string, unknown>>;
  permissionBodies: Array<{ slug: string; body: Record<string, unknown> }>;
  disconnected: string[];
  installed: string[];
  oauthStarts: Array<Record<string, unknown>>;
};

export const tool = (name: string, title: string, risk: string, permission = 'ASK'): Tool => ({
  name,
  title,
  risk,
  permission,
});

export const platforms = (): Array<Record<string, unknown>> => [
  {
    slug: 'fake-vendor',
    name: 'Fake Vendor',
    iconKey: 'plug',
    category: 'dev',
    connected: true,
    accountLabel: 'alice@example.com',
    needsAdminSetup: false,
    tools: [
      tool('list_items', 'List items', 'READ', 'ALWAYS'),
      tool('read_item', 'Read an item', 'READ'),
      tool('create_item', 'Create an item', 'WRITE'),
      tool('delete_item', 'Delete an item', 'DESTRUCTIVE'),
    ],
  },
  {
    slug: 'fake-tracker',
    name: 'Fake Tracker',
    iconKey: 'plug',
    category: 'work',
    connected: false,
    needsAdminSetup: false,
    tools: [],
  },
  {
    slug: 'fake-calendar',
    name: 'Fake Calendar',
    iconKey: 'plug',
    category: 'work',
    connected: false,
    needsAdminSetup: true,
    tools: [],
  },
];

export async function mockNetwork(page: Page, mock: Mock): Promise<void> {
  await page.route('**/api/v1/plugins/connections**', (route) => {
    const request = route.request();
    const slug = decodeURIComponent(request.url().split('/connections/')[1]?.split('/')[0] ?? '');
    if (request.method() === 'GET') {
      return json(route, mock.connections);
    }
    if (request.method() === 'PATCH') {
      mock.permissionBodies.push({
        slug,
        body: request.postDataJSON() as Record<string, unknown>,
      });
      return json(route, mock.connections.find((entry) => entry['slug'] === slug) ?? {});
    }
    if (request.method() === 'DELETE') {
      mock.disconnected.push(slug);
      mock.connections = mock.connections.map((entry) =>
        entry['slug'] === slug ? { ...entry, connected: false, tools: [] } : entry,
      );
      return route.fulfill({ status: 204 });
    }
    return route.fallback();
  });
  await page.route('**/api/v1/plugins/installs', (route) => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON() as { slug: string };
      mock.installed.push(body.slug);
      return json(route, { id: 'inst-1', slug: body.slug, enabled: true }, 201);
    }
    return json(route, []);
  });
  await page.route('**/api/v1/plugins/*/*/oauth/start', (route) => {
    mock.oauthStarts.push((route.request().postDataJSON() as Record<string, unknown>) ?? {});
    return json(route, {
      authorizeUrl: AUTHORIZE_URL,
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
    });
  });
}

export const fresh = (): Mock => ({
  connections: platforms(),
  permissionBodies: [],
  disconnected: [],
  installed: [],
  oauthStarts: [],
});
