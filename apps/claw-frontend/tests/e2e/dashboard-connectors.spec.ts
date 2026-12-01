import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { expectNoAxeViolations } from './helpers/axe';
import {
  NO_STACK_CREDENTIALS,
  canRunOnStack,
  openLocalStack,
  openSignedInContext,
  type LocalStack,
  type Session,
} from './helpers/local-stack';
import { settle } from './helpers/settle';

/**
 * GET /connectors is ADMIN_CONNECTORS_MANAGE on the server. The dashboard must ask only for a user
 * who holds it: an account without it used to get a 403 in the console on every visit. The
 * dashboard itself needs VIEW_DASHBOARD, which the USER role does not hold (route-gate.spec.ts),
 * so the account under test has a throw-away role with it.
 *
 * Run, from apps/claw-frontend (local stack only):
 *   PLAYWRIGHT_BASE_URL=https://claw.local node --env-file=../../.env \
 *     ../../node_modules/@playwright/test/cli.js test tests/e2e/dashboard-connectors.spec.ts
 */
const CONNECTOR_LIST = /\/api\/v1\/connectors(\?|$)/;

test.describe.configure({ mode: 'default' });
test.use({ ignoreHTTPSErrors: true });

let stack: LocalStack;
let member: Session;
let operator: Session;

test.beforeAll(async () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);
  test.setTimeout(180_000);
  stack = await openLocalStack();
  const viewerRole = await stack.createRole('dashview', ['CHAT_USE', 'VIEW_DASHBOARD']);
  member = await stack.createUser('dash', { roleId: viewerRole });
  operator = await stack.createUser('dashadmin', { isAdmin: true });
});

test.afterAll(async () => {
  if (stack !== undefined) {
    console.log(`cleanup: ${await stack.dispose()}`);
  }
});

type DashboardTraffic = { connectorCalls: number[]; forbidden: string[] };

async function visitDashboard(
  context: BrowserContext,
): Promise<{ page: Page; traffic: DashboardTraffic }> {
  const page = await context.newPage();
  const traffic: DashboardTraffic = { connectorCalls: [], forbidden: [] };
  page.on('response', (response) => {
    if (CONNECTOR_LIST.test(response.url())) {
      traffic.connectorCalls.push(response.status());
    }
    if (response.status() === 403) {
      traffic.forbidden.push(new URL(response.url()).pathname);
    }
  });
  await page.goto('/en/dashboard', { timeout: 150_000 });
  // The health card shows "up/total" only once the page's queries have answered.
  await expect(page.locator('[data-tour="dashboard-stats"]')).toContainText(/\d+\/\d+/, {
    timeout: 90_000,
  });
  await settle(page);
  return { page, traffic };
}

// The rule the frontend gate mirrors, asked of the real server with the same two accounts.
test('the server itself refuses the list without the permission', async () => {
  const refused = await stack.call(member.accessToken, 'GET', '/connectors?limit=1');
  const allowed = await stack.call(stack.admin.accessToken, 'GET', '/connectors?limit=1');

  expect([refused.status, allowed.status]).toEqual([403, 200]);
});

test('a dashboard viewer: no connector request, no 403, three stat cards', async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await openSignedInContext(browser, member);
  const { page, traffic } = await visitDashboard(context);

  expect(traffic.connectorCalls).toEqual([]);
  expect(traffic.forbidden).toEqual([]);
  await expect(page.locator('[data-tour="dashboard-stats"] > *')).toHaveCount(3);
  // Their way to Connectors and Routing is refused, so neither shortcut is drawn.
  await expect(page.locator('[data-tour="dashboard-quick-actions"] a')).toHaveCount(1);
  await expectNoAxeViolations(page, 'dashboard without the connector permission');
  await context.close();
});

test('an administrator: the connector list is read and its card drawn', async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await openSignedInContext(browser, operator);
  const { page, traffic } = await visitDashboard(context);

  expect(traffic.connectorCalls).toContain(200);
  await expect(page.locator('[data-tour="dashboard-stats"] > *')).toHaveCount(4);
  await context.close();
});
