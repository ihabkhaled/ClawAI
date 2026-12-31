'use client';

import { Sparkles } from 'lucide-react';
import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import {
  FLOATING_ACTION_DESKTOP_BOTTOM,
  FLOATING_ACTION_RAIL_SLOT_ONE,
} from '@/constants/floating-action.constants';
import { useRailClearance } from '@/hooks/layout/use-rail-clearance';
import { useTourContent } from '@/hooks/tour/use-tour-content';
import { useTourOffer } from '@/hooks/tour/use-tour-offer';
import { cn } from '@/lib/utils';

/**
 * A small card, bottom corner, a moment after someone lands on a page with a tour they have not
 * seen: "New here? Take a 1-minute tour". It never starts anything by itself and "Not now" is
 * remembered, so it does not nag. It sits under drawers and dialogs (their Save buttons) and steps
 * aside while the questions panel is open (its Send button).
 */
export function TourOffer(): ReactElement | null {
  const offer = useTourOffer();
  const content = useTourContent();
  const { cardRef } = useRailClearance<HTMLElement>();
  if (offer.offeredTourId === null) {
    return null;
  }
  const tour = content.tours[offer.offeredTourId];

  return (
    <section
      ref={cardRef}
      data-testid="tour-offer"
      aria-label={content.ui.offerTitle}
      className={cn(
        FLOATING_ACTION_RAIL_SLOT_ONE,
        FLOATING_ACTION_DESKTOP_BOTTOM,
        'bg-card z-40 flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2 rounded-xl border p-4 shadow-lg [body:has([data-testid=question-panel])_&]:hidden',
      )}
    >
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Sparkles className="text-primary h-4 w-4" aria-hidden="true" />
        {content.ui.offerTitle}
      </p>
      <p className="text-muted-foreground text-xs">
        {tour.title}: {tour.description}
      </p>
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={offer.never}>
          {content.ui.offerNever}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={offer.decline}>
          {content.ui.offerLater}
        </Button>
        <Button type="button" size="sm" onClick={offer.accept}>
          {content.ui.offerStart}
        </Button>
      </div>
    </section>
  );
}
