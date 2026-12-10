'use client';

import { useEffect } from 'react';

import { startSessionRestore } from '@/lib/session-restore';

/** While signed in without a token (just after a reload), asks the refresh cookie for one. */
export function useSessionRestore(isNeeded: boolean): void {
  useEffect(() => (isNeeded ? startSessionRestore() : undefined), [isNeeded]);
}
