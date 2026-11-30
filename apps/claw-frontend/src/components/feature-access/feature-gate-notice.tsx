import Link from 'next/link';
import type { ReactElement } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  FEATURE_DENIAL_REASON_KEYS,
  PRODUCT_FEATURE_NAME_KEYS,
} from '@/constants/feature-access.constants';
import { ROUTES } from '@/constants/routes.constants';
import { AlertVariant } from '@/enums/alert-variant.enum';
import type { FeatureGateNoticeProps } from '@/types/feature-access.types';

/**
 * Why new work is not offered, above a page that still shows what the user made: an upgrade offer
 * when the plan locks the feature, a "keep and manage" note when it is hidden, and a retry note
 * when access could not be checked. Draws nothing while allowed.
 */
export function FeatureGateNotice({
  access,
  hasContent,
  t,
}: FeatureGateNoticeProps): ReactElement | null {
  const feature = t(PRODUCT_FEATURE_NAME_KEYS[access.feature]);
  if (access.isUnknown) {
    return (
      <Alert
        variant={AlertVariant.Warning}
        title={t('featureAccess.unknown.title')}
        description={t('featureAccess.unknown.description')}
      />
    );
  }
  if (access.isLocked) {
    return (
      <div data-testid="feature-locked">
        <Alert
          variant={AlertVariant.Info}
          title={t('featureAccess.locked.title', { feature })}
          description={
            <div className="flex flex-col items-start gap-3">
              <p>{t('featureAccess.locked.description')}</p>
              <Button asChild size="sm" className="touch:min-h-11">
                <Link href={ROUTES.PLAN}>{t('featureAccess.locked.upgrade')}</Link>
              </Button>
            </div>
          }
        />
      </div>
    );
  }
  if (!access.isHidden || !hasContent) {
    return null;
  }
  const reason = access.reason === null ? '' : `${t(FEATURE_DENIAL_REASON_KEYS[access.reason])} `;
  return (
    <div data-testid="feature-keep-and-manage">
      <Alert
        variant={AlertVariant.Warning}
        title={t('featureAccess.hidden.keepTitle', { feature })}
        description={`${reason}${t('featureAccess.hidden.keepDescription')}`}
      />
    </div>
  );
}
