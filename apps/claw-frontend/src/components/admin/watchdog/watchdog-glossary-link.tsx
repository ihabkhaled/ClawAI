import { CircleHelp } from 'lucide-react';
import Link from 'next/link';
import type { ReactElement } from 'react';

import { ROUTES } from '@/constants/routes.constants';
import { WATCHDOG_GLOSSARY_ID } from '@/constants/watchdog-attack.constants';
import type { WatchdogGlossaryLinkProps } from '@/types/watchdog-attack.types';
import { openWatchdogGlossary } from '@/utilities/watchdog-glossary.utility';

/** A help link to the glossary: around a pill, or as a question mark beside a column title. */
export function WatchdogGlossaryLink({
  label,
  children,
  t,
}: WatchdogGlossaryLinkProps): ReactElement {
  const help = t('adminWatchdog.dashboard.help.openGlossary');
  return (
    <Link
      href={`${ROUTES.ADMIN_SECURITY_WATCHDOG_DASHBOARD}#${WATCHDOG_GLOSSARY_ID}`}
      onClick={openWatchdogGlossary}
      title={help}
      aria-label={`${label}: ${help}`}
      className="inline-flex items-center rounded-sm"
      data-testid="watchdog-glossary-link"
    >
      {children ?? <CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />}
    </Link>
  );
}
