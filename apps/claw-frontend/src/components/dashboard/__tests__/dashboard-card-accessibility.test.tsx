import { render, screen } from '@testing-library/react';
import { Plus } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { DashboardQuickActionCard } from '@/components/dashboard/dashboard-quick-action-card';
import {
  DASHBOARD_HEALTH_STATUS_BADGE_STYLES,
  DASHBOARD_OPERATIONAL_STATE_STYLES,
} from '@/constants/dashboard-status-styles.constants';

vi.mock('@/lib/i18n', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

describe('dashboard accessibility', () => {
  // WCAG 2.5.3: a name that leaves out visible text breaks voice control (axe label-content-name-mismatch).
  it('names a quick-action link by everything it shows', () => {
    render(
      <DashboardQuickActionCard
        action={{ href: '/chat', icon: Plus, label: 'new.label', description: 'new.description' }}
      />,
    );

    const link = screen.getByRole('link');
    expect(link).not.toHaveAttribute('aria-label');
    expect(link).toHaveAccessibleName(/new\.label.*new\.description/);
  });

  // The 600 shades and the bright status tokens measure 2.1 to 3.6:1 on a light card.
  it('never colours light-theme status text with a shade below AA', () => {
    const lightClasses = [
      ...Object.values(DASHBOARD_HEALTH_STATUS_BADGE_STYLES),
      ...Object.values(DASHBOARD_OPERATIONAL_STATE_STYLES).map((style) => style.pill),
    ].flatMap((classes) => classes.split(' '));

    expect(
      lightClasses.filter((name) => /^text-(warning|success|(amber|emerald)-[456]00)$/.test(name)),
    ).toEqual([]);
  });
});
