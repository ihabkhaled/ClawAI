import Link from 'next/link';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PRODUCT_FEATURE_NAME_KEYS } from '@/constants/feature-access.constants';
import { ROUTES } from '@/constants/routes.constants';
import type { FeatureUpgradeDialogProps } from '@/types/feature-access.types';

/** The upgrade offer of a locked feature, opened from the button that would have started it. */
export function FeatureUpgradeDialog({
  open,
  onOpenChange,
  feature,
  t,
}: FeatureUpgradeDialogProps): ReactElement {
  const name = t(PRODUCT_FEATURE_NAME_KEYS[feature]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="feature-upgrade-dialog">
        <DialogHeader>
          <DialogTitle>{t('featureAccess.locked.dialogTitle', { feature: name })}</DialogTitle>
          <DialogDescription>{t('featureAccess.locked.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            className="touch:min-h-11"
            onClick={() => onOpenChange(false)}
          >
            {t('featureAccess.locked.later')}
          </Button>
          <Button asChild className="touch:min-h-11">
            <Link href={ROUTES.PLAN}>{t('featureAccess.locked.upgrade')}</Link>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
