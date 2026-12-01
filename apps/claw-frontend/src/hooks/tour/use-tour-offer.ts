import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { TOUR_OFFER_DELAY_MS } from '@/constants/tour.constants';
import { useRoutePermissionGuard } from '@/hooks/auth/use-route-permission-guard';
import { useAvailableTours } from '@/hooks/tour/use-available-tours';
import { useTourStore } from '@/stores/tour.store';
import type { TourDefinition, TourOfferController } from '@/types/tour.types';
import { stripLocaleFromPathname } from '@/utilities/locale.utility';
import { tourAppliesToPath } from '@/utilities/tour-route.utility';

/**
 * Offers the first tour of the page a person has not seen, a moment after they arrive. It is an
 * offer, never an interruption: it never starts by itself, and "Not now" is remembered.
 */
export function useTourOffer(): TourOfferController {
  const pathname = usePathname();
  const path = stripLocaleFromPathname(pathname ?? '/');
  const activeTourId = useTourStore((state) => state.activeTourId);
  const progress = useTourStore((state) => state.progress);
  const start = useTourStore((state) => state.start);
  const dismissOffer = useTourStore((state) => state.dismissOffer);
  const setOffersDisabled = useTourStore((state) => state.setOffersDisabled);
  const [isReady, setIsReady] = useState(false);
  const tours = useAvailableTours();
  // A refused page shows "Access denied", so there is nothing for a tour to point at.
  const { allowed } = useRoutePermissionGuard();

  useEffect(() => {
    setIsReady(false);
    const timer = window.setTimeout(() => setIsReady(true), TOUR_OFFER_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [path]);

  const candidate: TourDefinition | undefined = tours.find(
    (tour) =>
      !progress.offersDisabled &&
      tour.autoOffer &&
      tourAppliesToPath(tour, path) &&
      progress.completed[tour.id] !== true &&
      progress.dismissedOffers[tour.id] !== true,
  );

  const offered =
    allowed && isReady && activeTourId === null && candidate !== undefined ? candidate : null;
  return {
    offeredTourId: offered?.id ?? null,
    accept: () => {
      if (offered !== null) {
        start(offered.id);
      }
    },
    decline: () => {
      if (offered !== null) {
        dismissOffer(offered.id);
      }
    },
    never: () => setOffersDisabled(true),
  };
}
