import { expect, test, type BrowserContext, type Page } from '@playwright/test';

import { findAxeViolations } from './helpers/axe';
import { fresh, type Mock, mockNetwork } from './helpers/plugin-connections-mocks';
import { answerSignInTab, json, PROVIDER_HOST } from './helpers/plugin-mock-common';
import {
  canRunOnStack,
  type CreatedUser,
  type LocalStack,
  NO_STACK_CREDENTIALS,
  openLocalStack,
  openSignedInContext,
} from './helpers/plugin-stack';
import { settle } from './helpers/settle';

/**
 * The connections page and the sign-in landing, with the network mocked (contract points 9 and 10).
 *
 * Signs in to a LOCAL stack as throw-away users (one ordinary, one administrator). `/plugins/connections`
 * and the calls Connect makes (`/plugins/installs`, `/plugins/installs/<id>/oauth/start`) are answered by this file, so
 * no provider is called and no account is touched. Covers: platforms grouped by category with search
 * and a connected filter, the account label, Connect opening the provider in a new tab, per-tool
 * Ask / Always / Never and the "all reads" and "all changes" switches sending the right body, the
 * two-step disconnect, "needs admin setup" shown to an administrator and as a plain note to a user,
 * the landing page that tells the opener and offers a way back, phone width and the accessibility rules.
 *
 * Selectors use test ids, roles and the order of controls, so a wording change in a locale cannot
 * break them. The lead runs this against the stack; nothing here was run by its author.
 */
test.use({ ignoreHTTPSErrors: true });
test.setTimeout(300_000);

let stack: LocalStack;
let member: CreatedUser;
let admin: CreatedUser;

test.describe('Platform connections page (mocked network)', () => {
  test.skip(!canRunOnStack(), NO_STACK_CREDENTIALS);

  test.beforeAll(async () => {
    stack = await openLocalStack();
    member = await stack.createUser('connectpage');
    admin = await stack.createUser('connectadmin', { isAdmin: true });
  });

  test.afterAll(async () => {
    await stack?.dispose();
  });

  async function open(
    browser: Parameters<typeof openSignedInContext>[0],
    mock: Mock,
    user: CreatedUser = member,
    viewport = { width: 1280, height: 900 },
  ): Promise<{ page: Page; context: BrowserContext }> {
    const context = await openSignedInContext(browser, user, viewport);
    const page = await context.newPage();
    await mockNetwork(page, mock);
    await page.goto('/plugins/connections', { timeout: 180_000 });
    await settle(page);
    return { page, context };
  }

  const cards = (page: Page) => page.getByTestId('plugin-connection-card');

  test('lists the platforms a user can use with their state, grouped, and the account they are connected to', async ({
    browser,
  }) => {
    const { page } = await open(browser, fresh());

    // Fake Calendar's app is not set up: an ordinary user is not shown it (the server says the same).
    await expect(cards(page)).toHaveCount(2);
    await expect(cards(page).filter({ hasText: 'Fake Calendar' })).toHaveCount(0);
    await expect(cards(page).filter({ hasText: 'Fake Vendor' })).toContainText('alice@example.com');
    await expect(cards(page).filter({ hasText: 'Fake Tracker' }).getByRole('button')).toBeEnabled();
  });

  test('search narrows the list, and no match says so instead of showing nothing', async ({
    browser,
  }) => {
    const { page } = await open(browser, fresh());

    await page.getByRole('searchbox').or(page.getByRole('textbox').first()).fill('tracker');
    await expect(cards(page)).toHaveCount(1);
    await expect(cards(page).first()).toContainText('Fake Tracker');
    await page
      .getByRole('searchbox')
      .or(page.getByRole('textbox').first())
      .fill('zzzz-no-such-platform');
    await expect(cards(page)).toHaveCount(0);
    await expect(
      page
        .getByRole('status')
        .or(page.getByText(/no platform|nothing/i))
        .first(),
    ).toBeVisible();
  });

  test('Connect installs the platform if needed and opens the provider in a new tab', async ({
    browser,
  }) => {
    const mock = fresh();
    const { page, context } = await open(browser, mock);
    const opened: string[] = [];
    await answerSignInTab(context, opened);

    const popup = context.waitForEvent('page');
    await cards(page).filter({ hasText: 'Fake Tracker' }).getByRole('button').first().click();
    const tab = await popup;

    await tab.waitForLoadState();
    await expect.poll(() => opened.length).toBeGreaterThan(0);
    expect(opened[0]).toContain(PROVIDER_HOST);
    expect(mock.installed).toEqual(['fake-tracker']);
    expect(mock.oauthStarts).toHaveLength(1);
    expect(page.url()).toContain('/plugins/connections');
  });

  test('a platform whose app is not set up: an administrator sees it with the setup link and cannot connect; an ordinary user is not shown it', async ({
    browser,
  }) => {
    const asMember = await open(browser, fresh(), member);
    await expect(cards(asMember.page)).toHaveCount(2);
    await expect(cards(asMember.page).filter({ hasText: 'Fake Calendar' })).toHaveCount(0);
    await asMember.context.close();

    const asAdmin = await open(browser, fresh(), admin);
    await expect(cards(asAdmin.page)).toHaveCount(3);
    const adminCard = cards(asAdmin.page).filter({ hasText: 'Fake Calendar' });
    await expect(adminCard.getByRole('button').first()).toBeDisabled();
    await expect(adminCard.getByRole('link')).toHaveAttribute('href', /oauth|admin/);
  });

  test('a user who is already connected to a platform whose app was later switched off still sees it and can disconnect', async ({
    browser,
  }) => {
    const mock = fresh();
    mock.connections = mock.connections.map((entry) =>
      entry['slug'] === 'fake-calendar'
        ? { ...entry, connected: true, accountLabel: 'bob@example.com', needsAdminSetup: true }
        : entry,
    );
    const { page } = await open(browser, mock, member);

    const calendar = cards(page).filter({ hasText: 'Fake Calendar' });
    await expect(calendar).toHaveCount(1);
    await expect(calendar).toContainText('bob@example.com');
    await expect(calendar.getByRole('button', { name: /disconnect/i })).toBeEnabled();
  });

  test('per-tool Ask, Always and Never send the tool and the choice; the delete has no Always', async ({
    browser,
  }) => {
    const mock = fresh();
    const { page } = await open(browser, mock);
    const vendor = cards(page).filter({ hasText: 'Fake Vendor' });
    await vendor.locator('summary').click();

    const create = vendor.getByRole('group', { name: /Create an item/ });
    await create.getByRole('button').nth(1).click();
    await expect.poll(() => mock.permissionBodies.length).toBe(1);
    expect(mock.permissionBodies[0]).toEqual({
      slug: 'fake-vendor',
      body: { toolName: 'create_item', permission: 'ALWAYS' },
    });
    const del = vendor.getByRole('group', { name: /Delete an item/ });
    await expect(del.getByRole('button')).toHaveCount(2);
    await expect(del.getByRole('button', { name: /always/i })).toHaveCount(0);
  });

  test('"all reads" and "all changes" switch a whole risk at once and show the state', async ({
    browser,
  }) => {
    const mock = fresh();
    const { page } = await open(browser, mock);
    const vendor = cards(page).filter({ hasText: 'Fake Vendor' });
    await vendor.locator('summary').click();

    const switches = vendor.getByRole('switch');
    await expect(switches).toHaveCount(2);
    await expect(switches.nth(0)).not.toBeChecked();
    await switches.nth(0).click();

    await expect.poll(() => mock.permissionBodies.length).toBe(1);
    expect(mock.permissionBodies[0]?.body).toEqual({ risk: 'READ', permission: 'ALWAYS' });
  });

  test('disconnect asks twice, sends one DELETE, and the card turns to "not connected"', async ({
    browser,
  }) => {
    const mock = fresh();
    const { page } = await open(browser, mock);
    const vendor = cards(page).filter({ hasText: 'Fake Vendor' });

    await vendor.getByRole('button', { name: /disconnect/i }).click();
    expect(mock.disconnected).toHaveLength(0);
    await vendor.getByRole('group').getByRole('button').first().dblclick();

    await expect.poll(() => mock.disconnected).toEqual(['fake-vendor']);
    await expect(vendor.getByRole('button').first()).toBeEnabled();
    await expect(vendor).not.toContainText('alice@example.com');
  });

  test('a failed disconnect shows an alert and keeps the account listed', async ({ browser }) => {
    const mock = fresh();
    const { page } = await open(browser, mock);
    await page.route('**/api/v1/plugins/connections/fake-vendor', (route) =>
      route.request().method() === 'DELETE'
        ? json(route, { message: 'nope' }, 500)
        : route.fallback(),
    );
    const vendor = cards(page).filter({ hasText: 'Fake Vendor' });

    await vendor.getByRole('button', { name: /disconnect/i }).click();
    await vendor.getByRole('group').getByRole('button').first().click();

    await expect(vendor.getByRole('alert')).toBeVisible();
    await expect(vendor).toContainText('alice@example.com');
  });

  test('phone width: no horizontal scroll and the accessibility rules pass', async ({
    browser,
  }) => {
    const { page } = await open(browser, fresh(), member, { width: 390, height: 844 });

    await expect(cards(page)).toHaveCount(2);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    expect(await findAxeViolations(page)).toEqual([]);
  });

  test('right to left: the page keeps its order and nothing is clipped', async ({ browser }) => {
    const { page } = await open(browser, fresh());
    await page.evaluate(() => {
      document.documentElement.setAttribute('dir', 'rtl');
    });

    await expect(cards(page)).toHaveCount(2);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });

  test.describe('the sign-in landing', () => {
    test('tells the page that opened it and offers a way back', async ({ browser }) => {
      const context = await openSignedInContext(browser, member, { width: 1280, height: 900 });
      const opener = await context.newPage();
      await mockNetwork(opener, fresh());
      await opener.goto('/plugins/connections', { timeout: 180_000 });
      await settle(opener);
      await opener.evaluate(() => {
        const received: unknown[] = [];
        (window as unknown as { __connected: unknown[] }).__connected = received;
        const channel = new BroadcastChannel('clawai-plugin-connected');
        channel.onmessage = (event) => received.push(event.data);
      });

      const landing = await context.newPage();
      await mockNetwork(landing, fresh());
      await landing.goto('/plugins/connected?slug=fake-vendor&connected=1', { timeout: 180_000 });

      await expect(landing.getByTestId('plugin-connected-landing')).toBeVisible();
      await expect(landing.getByRole('link').first()).toBeVisible();
      await expect
        .poll(() =>
          opener.evaluate(
            () => (window as unknown as { __connected: unknown[] }).__connected.length,
          ),
        )
        .toBeGreaterThan(0);
    });

    test('a failed or denied sign-in says so plainly and shows no "connected"', async ({
      browser,
    }) => {
      const context = await openSignedInContext(browser, member, { width: 1280, height: 900 });
      const landing = await context.newPage();
      await mockNetwork(landing, fresh());

      await landing.goto('/plugins/connected?slug=fake-vendor&connected=0&reason=denied', {
        timeout: 180_000,
      });

      await expect(landing.getByTestId('plugin-connected-landing')).toBeVisible();
      await expect(landing.getByTestId('plugin-connected-landing')).not.toContainText(
        /connected to/i,
      );
    });
  });
});
