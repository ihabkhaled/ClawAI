import { EyeOff } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import {
  FEATURE_DENIAL_REASON_KEYS,
  PRODUCT_FEATURE_NAME_KEYS,
} from '@/constants/feature-access.constants';
import { useHomeDestination } from '@/hooks/auth/use-home-destination';
import type { FeatureUnavailableProps } from '@/types/feature-access.types';

/** A hidden feature's page for an account that made nothing there: nothing to manage, no offer. */
export function FeatureUnavailable({ access, t }: FeatureUnavailableProps): ReactElement {
  const feature = t(PRODUCT_FEATURE_NAME_KEYS[access.feature]);
  const home = useHomeDestination();
  return (
    <div
      className="flex min-h-[50vh] flex-col items-center justify-center px-4 text-center"
      data-testid="feature-unavailable"
    >
      <div className="bg-muted text-muted-foreground flex h-16 w-16 items-center justify-center rounded-full">
        <EyeOff className="h-8 w-8" aria-hidden="true" />
      </div>
      <h1 className="mt-6 text-xl font-semibold tracking-tight">
        {t('featureAccess.hidden.pageTitle')}
      </h1>
      <p className="text-muted-foreground mt-2 max-w-md text-sm">
        {t('featureAccess.hidden.pageDescription', { feature })}
      </p>
      {access.reason === null ? null : (
        <p className="text-muted-foreground mt-1 max-w-md text-sm">
          {t(FEATURE_DENIAL_REASON_KEYS[access.reason])}
        </p>
      )}
      <Button asChild className="touch:min-h-11 mt-6">
        <Link href={home.href}>{t(home.labelKey)}</Link>
      </Button>
    </div>
  );
}
