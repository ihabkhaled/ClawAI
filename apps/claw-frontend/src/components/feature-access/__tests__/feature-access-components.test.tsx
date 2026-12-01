import { FeatureDenialReason, ProductFeature } from '@claw/shared-types';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { FeatureCreateAction } from '@/components/feature-access/feature-create-action';
import { FeatureGateNotice } from '@/components/feature-access/feature-gate-notice';
import { FeatureUnavailable } from '@/components/feature-access/feature-unavailable';
import { FeatureAccessStatus } from '@/enums/feature-access-status.enum';
import { toFeatureAccessView } from '@/utilities/feature-access.utility';

const t = (key: string): string => key;
const access = (status: FeatureAccessStatus, reason: FeatureDenialReason | null = null) =>
  toFeatureAccessView(ProductFeature.THREAD_GENERATION, { status, reason });

describe('FeatureGateNotice', () => {
  it('offers the upgrade when the plan locks the feature', () => {
    render(
      <FeatureGateNotice
        access={access(FeatureAccessStatus.LOCKED, FeatureDenialReason.PLAN_LOCKED)}
        hasContent={false}
        t={t}
      />,
    );
    expect(screen.getByRole('link', { name: 'featureAccess.locked.upgrade' })).toHaveAttribute(
      'href',
      '/plan',
    );
  });

  it('says content stays manageable when hidden, with no upgrade link', () => {
    render(
      <FeatureGateNotice
        access={access(FeatureAccessStatus.HIDDEN, FeatureDenialReason.ROLE)}
        hasContent
        t={t}
      />,
    );
    expect(screen.getByTestId('feature-keep-and-manage')).toHaveTextContent(
      'featureAccess.reason.ROLE',
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('draws nothing while allowed', () => {
    const { container } = render(
      <FeatureGateNotice access={access(FeatureAccessStatus.ALLOWED)} hasContent t={t} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('FeatureCreateAction', () => {
  const props = { label: 'Create', onCreate: vi.fn(), onLockedClick: vi.fn(), t };

  it('is absent when hidden', () => {
    render(<FeatureCreateAction {...props} access={access(FeatureAccessStatus.HIDDEN)} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('opens the offer, not the form, when locked', async () => {
    const onCreate = vi.fn();
    const onLockedClick = vi.fn();
    render(
      <FeatureCreateAction
        {...props}
        onCreate={onCreate}
        onLockedClick={onLockedClick}
        access={access(FeatureAccessStatus.LOCKED)}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: /Create/ }));
    expect(onLockedClick).toHaveBeenCalledOnce();
    expect(onCreate).not.toHaveBeenCalled();
  });

  it('creates when allowed', async () => {
    const onCreate = vi.fn();
    render(
      <FeatureCreateAction
        {...props}
        onCreate={onCreate}
        access={access(FeatureAccessStatus.ALLOWED)}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(onCreate).toHaveBeenCalledOnce();
  });
});

describe('FeatureUnavailable', () => {
  // The way back follows the account (home-destination.test.tsx covers both destinations).
  it('explains a hidden page and links back to Chat, with no upgrade offer', () => {
    render(
      <FeatureUnavailable
        access={access(FeatureAccessStatus.HIDDEN, FeatureDenialReason.PLAN_HIDDEN)}
        t={t}
      />,
    );
    expect(screen.getByRole('link', { name: 'common.backToChat' })).toHaveAttribute(
      'href',
      '/chat',
    );
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });
});
