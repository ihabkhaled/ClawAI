'use client';

import type { AbuseSwitchedOffNoteProps } from '@/types/admin-abuse.types';

/** Shown while the platform-wide kill switch is off: signals are recorded but nobody is suspended. */
export function AbuseSwitchedOffNote({
  autoSuspendEnabled,
  t,
}: AbuseSwitchedOffNoteProps): React.ReactElement | null {
  return autoSuspendEnabled ? null : (
    <p className="text-warning text-xs" data-testid="user-abuse-switched-off">
      {t('adminAbuse.history.switchedOff')}
    </p>
  );
}
