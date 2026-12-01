import Link from 'next/link';
import type { ReactElement } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { ROUTES } from '@/constants/routes.constants';
import { AlertVariant } from '@/enums/alert-variant.enum';
import type { PlanLockedOfferProps } from '@/types/feature-access.types';

/**
 * The one upgrade offer for something the plan locks: what is locked, why, and the way to the
 * plans page. Used by a locked product feature and by a page the plan does not include.
 */
export function PlanLockedOffer({ title, description, t }: PlanLockedOfferProps): ReactElement {
  return (
    <div data-testid="feature-locked">
      <Alert
        variant={AlertVariant.Info}
        title={title}
        description={
          <div className="flex flex-col items-start gap-3">
            <p>{description}</p>
            <Button asChild size="sm" className="touch:min-h-11">
              <Link href={ROUTES.PLAN}>{t('featureAccess.locked.upgrade')}</Link>
            </Button>
          </div>
        }
      />
    </div>
  );
}
