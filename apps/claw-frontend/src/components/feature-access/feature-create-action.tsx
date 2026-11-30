import { Lock, Plus } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import type { FeatureCreateActionProps } from '@/types/feature-access.types';

/**
 * A "start new work" button: normal when allowed, a locked button that opens the upgrade offer when
 * the plan locks the feature, and nothing at all when it is hidden or still loading.
 */
export function FeatureCreateAction({
  access,
  label,
  onCreate,
  onLockedClick,
  dataTour,
  t,
}: FeatureCreateActionProps): ReactElement | null {
  if (access.isLocked) {
    return (
      <Button
        type="button"
        variant="outline"
        className="touch:min-h-11"
        onClick={onLockedClick}
        data-testid="feature-create-locked"
      >
        <Lock className="h-4 w-4" aria-hidden="true" />
        {label}
        <span className="sr-only">{t('featureAccess.locked.navHint')}</span>
      </Button>
    );
  }
  if (!access.canCreate) {
    return null;
  }
  return (
    <Button type="button" className="touch:min-h-11" onClick={onCreate} data-tour={dataTour}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      {label}
    </Button>
  );
}
