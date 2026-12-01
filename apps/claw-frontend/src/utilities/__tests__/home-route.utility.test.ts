import { describe, expect, it } from 'vitest';

import { ROUTES } from '@/constants/routes.constants';
import { Permission, UserRole } from '@/enums';
import type { UserProfile } from '@/types';
import { resolveHomeDestination, resolveRouteForUser } from '@/utilities/home-route.utility';
import { requiredRequirementForPath } from '@/utilities/route-permission.utility';

const account = (role: UserRole, permissions: Permission[]): UserProfile =>
  ({ id: 'u1', role, permissions }) as unknown as UserProfile;

const ordinary = account(UserRole.USER, [Permission.CHAT_USE]);
const viewer = account(UserRole.USER, [Permission.VIEW_DASHBOARD]);
const admin = account(UserRole.ADMIN, []);

describe('resolveHomeDestination', () => {
  it('sends a holder of VIEW_DASHBOARD to the dashboard, with the matching label', () => {
    expect(resolveHomeDestination(true)).toEqual({
      href: ROUTES.DASHBOARD,
      labelKey: 'common.backToDashboard',
    });
  });

  it('sends everyone else to Chat, with the matching label', () => {
    expect(resolveHomeDestination(false)).toEqual({
      href: ROUTES.CHAT,
      labelKey: 'common.backToChat',
    });
  });

  it('lands on a page with no requirement, so the way back can never refuse or loop', () => {
    expect(requiredRequirementForPath(resolveHomeDestination(false).href)).toBeNull();
  });
});

describe('resolveRouteForUser', () => {
  it.each([
    ['/dashboard', '/chat'],
    ['/dashboard/', '/chat'],
    ['/dashboard?tab=health', '/chat'],
    ['/dashboard#health', '/chat'],
    ['/en/dashboard', '/en/chat'],
    ['/ar/dashboard?x=1#y', '/ar/chat'],
  ])('replaces %s with %s for a user without VIEW_DASHBOARD', (route, expected) => {
    expect(resolveRouteForUser(route, ordinary)).toBe(expected);
  });

  it.each(['/dashboard', '/en/dashboard'])(
    'keeps %s for a holder and an administrator',
    (route) => {
      expect(resolveRouteForUser(route, viewer)).toBe(route);
      expect(resolveRouteForUser(route, admin)).toBe(route);
    },
  );

  it.each(['/chat', '/en/files?folder=1', '/dashboards', '/admin/billing/dashboard', '/'])(
    'leaves %s alone',
    (route) => {
      expect(resolveRouteForUser(route, ordinary)).toBe(route);
    },
  );

  it('treats a missing account as one without the permission', () => {
    expect(resolveRouteForUser('/dashboard', null)).toBe('/chat');
  });
});
