'use client';

import { useRef } from 'react';

import { FLOATING_RAIL_CLEARANCE_CONFIG } from '@/constants/floating-obstacle.constants';
import { useFloatingObstacleClearance } from '@/hooks/layout/use-floating-obstacle-clearance';
import type { UseRailClearanceReturn } from '@/types';

/**
 * The ref a floating card puts on itself so it stays above the message box: it measures the
 * `data-rail-obstacle` furniture under the card and publishes `--rail-obstacle-clearance`.
 */
export function useRailClearance<T extends HTMLElement>(): UseRailClearanceReturn<T> {
  const cardRef = useRef<T | null>(null);
  useFloatingObstacleClearance(cardRef, FLOATING_RAIL_CLEARANCE_CONFIG);
  return { cardRef };
}
