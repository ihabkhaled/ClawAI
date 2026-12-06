import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ResearchDepthCard } from '@/components/research/governance/research-depth-card';
import type { UseResearchSettingsFormReturn } from '@/types/research-governance.types';
import { settingsToDraft } from '@/utilities/research-governance.utility';

const settings = {
  level5Enabled: false,
  fallbackMaxDepth: 3,
  levelBudgets: [1, 2, 4, 6, 10, 14].map((queries) => ({ queries, pages: 8 })),
  unitCosts: { search: {}, platformCall: 0, pageFetch: 0, pageExtract: 0 },
  updatedBy: null,
  updatedAt: null,
};

const controllerOf = (extra: object, change = vi.fn()): UseResearchSettingsFormReturn =>
  ({
    draft: settingsToDraft({ ...settings, ...extra }),
    change,
    changeLevel: vi.fn(),
    resetLevels: vi.fn(),
  }) as unknown as UseResearchSettingsFormReturn;

const t = (key: string): string => key;

describe('ResearchDepthCard platform content switch', () => {
  it('toggles platformContentEnabled', () => {
    const change = vi.fn();
    render(
      <ResearchDepthCard
        t={t}
        controller={controllerOf({ platformContentEnabled: true }, change)}
      />,
    );
    const toggle = screen.getByRole('switch', { name: 'researchGovernance.depth.platformContent' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(change).toHaveBeenCalledWith({ platformContentEnabled: false });
  });

  it('is hidden when the service does not send the field', () => {
    render(<ResearchDepthCard t={t} controller={controllerOf({})} />);
    expect(
      screen.queryByRole('switch', { name: 'researchGovernance.depth.platformContent' }),
    ).toBeNull();
  });
});
