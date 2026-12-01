import { FeatureDenialReason, ProductFeature } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { AccessDenied } from '@/components/admin/access-denied';
import { FeatureUnavailable } from '@/components/feature-access/feature-unavailable';
import { Permission, UserRole } from '@/enums';
import { FeatureAccessStatus } from '@/enums/feature-access-status.enum';
import { useAuthStore } from '@/stores/auth.store';
import type { UserProfile } from '@/types';
import { toFeatureAccessView } from '@/utilities/feature-access.utility';

const t = (key: string): string => key;

function signInAs(role: UserRole, permissions: Permission[]): void {
  useAuthStore.getState().setAuth({
    accessToken: 'a',
    refreshToken: 'r',
    user: { id: 'u1', role, permissions } as unknown as UserProfile,
    persistent: true,
  });
}

const screens = [
  ['AccessDenied', () => <AccessDenied t={t} />],
  [
    'FeatureUnavailable',
    () => (
      <FeatureUnavailable
        access={toFeatureAccessView(ProductFeature.LIVE_VIDEOS, {
          status: FeatureAccessStatus.HIDDEN,
          reason: FeatureDenialReason.PLAN_HIDDEN,
        })}
        t={t}
      />
    ),
  ],
] as const;

describe.each(screens)('the way out of %s', (_name, Screen) => {
  afterEach(() => useAuthStore.getState().clearAuth());

  it('is Chat, and says so, for an account without VIEW_DASHBOARD', () => {
    signInAs(UserRole.USER, [Permission.CHAT_USE]);
    render(<Screen />);

    expect(screen.getByRole('link', { name: 'common.backToChat' })).toHaveAttribute(
      'href',
      '/chat',
    );
    expect(screen.queryByRole('link', { name: 'common.backToDashboard' })).toBeNull();
  });

  it.each([
    ['a holder of VIEW_DASHBOARD', UserRole.USER, [Permission.VIEW_DASHBOARD]],
    ['an administrator', UserRole.ADMIN, []],
  ])('is the dashboard for %s', (_who, role, permissions) => {
    signInAs(role, permissions);
    render(<Screen />);

    expect(screen.getByRole('link', { name: 'common.backToDashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
  });
});
