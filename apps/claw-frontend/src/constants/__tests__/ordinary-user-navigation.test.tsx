import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactElement, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import manifest from '@/app/manifest';
import { DASHBOARD_QUICK_ACTIONS } from '@/constants/dashboard.constants';
import { MOBILE_BOTTOM_NAV_ITEMS } from '@/constants/mobile-bottom-nav.constants';
import { ROUTES } from '@/constants/routes.constants';
import { SIDEBAR_NAV_ITEMS, type SidebarItem } from '@/constants/sidebar.constants';
import { Permission, PlanFeature, UserRole } from '@/enums';
import { Locale } from '@/enums/locale.enum';
import { useRoutePermissionGuard } from '@/hooks/auth/use-route-permission-guard';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';
import { isRouteOpenTo } from '@/utilities/route-permission.utility';
import {
  filterMobileBottomNavItems,
  filterSidebarItems,
} from '@/utilities/sidebar-visibility.utility';

/**
 * With the route gate on, an ordinary account must never be offered a page that then refuses it.
 * The grants are read from auth-service's own seed list, so a change there is tested here.
 */
let mockPathname = '/chat';
let planGates: Record<string, boolean> = {};

vi.mock('next/navigation', () => ({ usePathname: (): string => mockPathname }));
vi.mock('@/repositories/auth/auth.repository', () => ({
  authRepository: {
    entitlements: () => Promise.resolve({ plan: { featureGates: planGates } }),
    me: () => new Promise(() => undefined),
  },
}));

const SRC = path.resolve(__dirname, '../..');
const SEED_FILE = path.resolve(
  SRC,
  '../../claw-auth-service/src/common/constants/rbac.constants.ts',
);

function defaultUserPermissions(): Permission[] {
  const source = readFileSync(SEED_FILE, 'utf8');
  const start = source.indexOf('export const USER_DEFAULT_PERMISSIONS');
  const block = source.slice(start, source.indexOf('\n];', start));
  return [...block.matchAll(/^\s*Permission\.([A-Z_]+),/gmu)].map(
    (match) => match[1] as Permission,
  );
}

const DEFAULT_GRANTS = defaultUserPermissions();
const ALL_GATES = Object.fromEntries(Object.values(PlanFeature).map((gate) => [gate, true]));
const PLANS: [string, Record<string, boolean>][] = [
  ['every plan feature on', ALL_GATES],
  ['every plan feature off', {}],
];
const GRANT_SETS: [string, Permission[]][] = [
  ['the seeded USER grants', DEFAULT_GRANTS],
  ['chat only', [Permission.CHAT_USE]],
  ['no grants at all', []],
];

/** Pages ordinary users are meant to use. None of them may be refused to the seeded USER role. */
const MEANT_FOR_USERS = [
  '/chat',
  '/chat/thread-1',
  '/files',
  '/threads',
  '/threads/my/suggestions',
  '/threads/review/p1',
  '/board',
  '/live',
  '/highlights',
  '/highlights/new',
  '/highlights/job-1',
  '/highlights/youtube/callback',
  '/plan',
  '/billing',
  '/billing/checkout',
  '/billing/return',
  '/billing/cancelled',
  '/usage',
  '/settings',
  '/settings/change-password',
  '/settings/devices',
  '/settings/devices/d1',
  '/profile',
  '/authorize/vscode',
  '/workspace',
  '/workspace/app-configs',
  '/workspace/connectors/c1',
  '/workspace/oauth/callback',
  '/agent',
  '/agent/connect',
  '/agent/pair',
  '/plugins',
  '/plugins/installed',
  '/pricing',
  '/coding-agent',
];

function setAccount(role: UserRole, permissions: Permission[]): void {
  act(() => {
    useAuthStore.getState().setAuth({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      user: { id: 'u1', role, permissions } as unknown as UserProfile,
      persistent: true,
    });
  });
}

function wrapper({ children }: { children: ReactNode }): ReactElement {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

/** What the real gate says about an address, once the plan has answered. */
async function gateAllows(address: string): Promise<boolean> {
  mockPathname = address;
  const view = renderHook(() => useRoutePermissionGuard(), { wrapper });
  await waitFor(() => expect(view.result.current.isLoading).toBe(false));
  const { allowed } = view.result.current;
  view.unmount();
  return allowed;
}

async function refusedAmong(routes: readonly string[]): Promise<string[]> {
  const refused: string[] = [];
  for (const route of routes) {
    for (const address of [route, `/en${route}`, `/ar${route}`]) {
      if (!(await gateAllows(address))) {
        refused.push(address);
      }
    }
  }
  return refused;
}

const flatten = (items: readonly SidebarItem[]): string[] =>
  items.flatMap((item) => [item.href, ...flatten(item.children ?? [])]);

describe('an ordinary account is never offered a page the gate refuses', () => {
  beforeEach(() => {
    planGates = {};
    act(() => useAuthStore.getState().clearAuth());
  });

  it('reads the seeded grants from auth-service', () => {
    expect(DEFAULT_GRANTS).toContain(Permission.CHAT_USE);
    expect(DEFAULT_GRANTS).toContain(Permission.FILES_USE);
    expect(DEFAULT_GRANTS).not.toContain(Permission.VIEW_DASHBOARD);
    expect(DEFAULT_GRANTS.length).toBeGreaterThan(30);
  });

  describe.each(GRANT_SETS)('with %s', (_grantName, grants) => {
    it.each(PLANS)(
      'every sidebar and bottom-nav link opens (%s)',
      async (_planName, gates) => {
        planGates = gates;
        setAccount(UserRole.USER, grants);
        const can = (permission: Permission): boolean => grants.includes(permission);
        const has = (feature: PlanFeature): boolean => gates[feature] === true;
        const sidebar = flatten(filterSidebarItems(SIDEBAR_NAV_ITEMS, can, has));
        const bottomNav = filterMobileBottomNavItems(MOBILE_BOTTOM_NAV_ITEMS, can, has).map(
          (item) => item.href,
        );

        expect(sidebar).toContain(ROUTES.CHAT);
        expect(sidebar).not.toContain(ROUTES.DASHBOARD);
        expect(bottomNav).toContain(ROUTES.CHAT);
        await expect(refusedAmong([...new Set([...sidebar, ...bottomNav])])).resolves.toEqual([]);
      },
      60_000,
    );
  });

  it('keeps every page ordinary users are meant to use', async () => {
    planGates = ALL_GATES;
    setAccount(UserRole.USER, DEFAULT_GRANTS);

    await expect(refusedAmong(MEANT_FOR_USERS)).resolves.toEqual([]);
  }, 60_000);

  it('refuses the dashboard to the seeded USER role and opens it to an administrator', async () => {
    planGates = ALL_GATES;
    setAccount(UserRole.USER, DEFAULT_GRANTS);
    await expect(gateAllows('/en/dashboard')).resolves.toBe(false);

    setAccount(UserRole.ADMIN, []);
    await expect(gateAllows('/en/dashboard')).resolves.toBe(true);
    await expect(refusedAmong(flatten(SIDEBAR_NAV_ITEMS))).resolves.toEqual([]);
  }, 120_000);

  it('offers only openable pages in the installed-app shortcuts', () => {
    const can = (permission: Permission): boolean => DEFAULT_GRANTS.includes(permission);
    const urls = (manifest().shortcuts ?? []).map((shortcut) => shortcut.url);

    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => !isRouteOpenTo(url, can, () => false))).toEqual([]);
  });

  it('starts the installed app on a page with no requirement', () => {
    expect(
      isRouteOpenTo(
        manifest().start_url ?? '',
        () => false,
        () => false,
      ),
    ).toBe(true);
  });

  it('leaves an ordinary user only the chat quick action on a dashboard', () => {
    const can = (permission: Permission): boolean => DEFAULT_GRANTS.includes(permission);

    expect(
      DASHBOARD_QUICK_ACTIONS.filter((action) => isRouteOpenTo(action.href, can, () => true)).map(
        (action) => action.href,
      ),
    ).toEqual([ROUTES.CHAT]);
  });

  it.each(Object.values(Locale))('answers the same under /%s', async (locale) => {
    setAccount(UserRole.USER, DEFAULT_GRANTS);

    await expect(gateAllows(`/${locale}/connectors`)).resolves.toBe(false);
    await expect(gateAllows(`/${locale}/chat`)).resolves.toBe(true);
  });
});

/** Every way to the dashboard goes through the shared helper; a direct link strands people. */
describe('links to the dashboard', () => {
  const ALLOWED = new Set([
    // The helper's own destinations.
    'constants/home-route.constants.ts',
    // Filtered by ROUTE_PERMISSIONS before it is drawn.
    'constants/sidebar.constants.ts',
    // The gate itself.
    'constants/route-permissions.constants.ts',
    // The page returns AccessDenied unless the role is ADMIN, who holds every permission.
    'app/(portal)/admin/page.tsx',
    // The rule that swaps the dashboard for Chat.
    'utilities/home-route.utility.ts',
  ]);

  function sourceFiles(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        return entry.name === '__tests__' ? [] : sourceFiles(full);
      }
      return /\.tsx?$/u.test(entry.name) ? [full] : [];
    });
  }

  it('are written in no other file', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => readFileSync(file, 'utf8').includes('ROUTES.DASHBOARD'))
      .map((file) => path.relative(SRC, file).replaceAll('\\', '/'))
      .filter((file) => !ALLOWED.has(file));

    expect(offenders).toEqual([]);
  });
});
