import type { HighlightPolicySettings } from '@claw/shared-types';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AdminHighlightPolicy } from '@/components/admin/highlights/admin-highlight-policy';
import { HighlightPolicySwitch } from '@/enums/highlight.enum';
import type { UseAdminHighlightPolicyResult } from '@/types/highlight-admin.types';
import { englishT } from '@/utilities/__tests__/highlight-ui.fixture';
import { platformModelCatalog } from '@/utilities/platform-model-chain.utility';

vi.mock('@/lib/i18n/use-translation', () => ({ useTranslation: () => ({ t: englishT }) }));

const LABEL = 'Ask for the experimental YouTube download permission when a user connects a channel';

function policyWith(config: Record<string, unknown>): UseAdminHighlightPolicyResult {
  return {
    isLoading: false,
    isError: false,
    version: 7,
    config: {
      featureEnabled: true,
      killSwitch: false,
      uploadsEnabled: true,
      platformModelChains: { vision: [], text: [] },
      ...config,
    } as unknown as HighlightPolicySettings,
    modelCatalog: platformModelCatalog([], false),
    globalRows: [],
    addedRows: [],
    planSlugs: [],
    addPlan: vi.fn(),
    plans: [],
    deniedPlatforms: '',
    note: '',
    isDirty: false,
    hasInvalid: false,
    isSaving: false,
    rollbackVersion: '',
    setText: vi.fn(),
    setSwitch: vi.fn(),
    setPlanEnabled: vi.fn(),
    setDeniedPlatforms: vi.fn(),
    setChain: vi.fn(),
    setNote: vi.fn(),
    setRollbackVersion: vi.fn(),
    save: vi.fn(),
    rollback: vi.fn(),
    retry: vi.fn(),
  };
}

function mount(policy: UseAdminHighlightPolicyResult): void {
  render(<AdminHighlightPolicy policy={policy} t={englishT} />);
}

describe('the youtube.download switch on the admin policy page', () => {
  it('is off while the stored policy has no key, unlike the switches that default to on', () => {
    mount(policyWith({}));

    expect(screen.getByRole('checkbox', { name: new RegExp(LABEL) })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /Time sentence ends exactly/ })).toBeChecked();
  });

  it('is on when the stored policy says so', () => {
    mount(policyWith({ youtubeDownloadScopeEnabled: true }));

    expect(screen.getByRole('checkbox', { name: new RegExp(LABEL) })).toBeChecked();
  });

  it('says plainly what it is: experimental, undocumented, unused, an extra permission, a review', () => {
    mount(policyWith({}));

    const hint = screen.getByText(/^Experimental\./);
    expect(hint).toHaveTextContent('Google does not document this permission');
    expect(hint).toHaveTextContent('nothing in ClawAI uses it yet');
    expect(hint).toHaveTextContent('users see one extra, optional permission');
    expect(hint).toHaveTextContent("Google's app review may ask why");
    expect(screen.getByRole('checkbox', { name: new RegExp(LABEL) })).toHaveAccessibleDescription(
      hint.textContent ?? '',
    );
  });

  it('asks the editor to turn it on when ticked', () => {
    const policy = policyWith({});
    mount(policy);

    fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(LABEL) }));

    expect(policy.setSwitch).toHaveBeenCalledWith(
      HighlightPolicySwitch.YOUTUBE_DOWNLOAD_SCOPE,
      true,
    );
  });

  it('gives no explanation to the switches that need none', () => {
    mount(policyWith({}));

    expect(screen.getAllByText(/Experimental\./)).toHaveLength(1);
  });
});
