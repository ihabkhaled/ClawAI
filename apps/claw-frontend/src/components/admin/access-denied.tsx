import { ShieldOff } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { useHomeDestination } from '@/hooks/auth/use-home-destination';
import type { AccessDeniedProps } from '@/types';

// Friendly access-denied splash for gated pages. Renders a centered lucide
// illustration + clear messaging + a way back so the user is never stranded:
// the dashboard for an account that may open it, Chat for everyone else
// (useHomeDestination). Used by the portal route gate and the admin pages.
export function AccessDenied({ t }: AccessDeniedProps): React.ReactElement {
  const home = useHomeDestination();

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center px-4 text-center">
      <div className="bg-destructive/10 text-destructive flex h-20 w-20 items-center justify-center rounded-full">
        <ShieldOff className="h-10 w-10" aria-hidden="true" />
      </div>
      <h2 className="mt-6 text-xl font-semibold tracking-tight sm:text-2xl">
        {t('common.accessDeniedTitle')}
      </h2>
      <p className="text-muted-foreground mt-2 max-w-md text-sm">{t('common.accessDeniedBody')}</p>
      <Button asChild className="mt-6">
        <Link href={home.href}>{t(home.labelKey)}</Link>
      </Button>
    </div>
  );
}
