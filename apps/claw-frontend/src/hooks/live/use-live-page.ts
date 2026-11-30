import { ProductFeature } from '@claw/shared-types';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';

import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useLiveHistory } from '@/hooks/live/use-live-history';
import { useLiveHistoryActions } from '@/hooks/live/use-live-history-actions';
import { useLiveStartForm } from '@/hooks/live/use-live-start-form';
import { useLiveSummaryStart } from '@/hooks/live/use-live-summary-start';
import { useLiveUsage } from '@/hooks/live/use-live-usage';
import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { LiveCreateSessionInput, UseLivePageResult } from '@/types/live.types';
import { resolveFeaturePageView } from '@/utilities/feature-access.utility';
import { liveHistoryClockOrigin } from '@/utilities/live-request.utility';

/** Controller for /live: the start form, the modal's input, history, history detail and usage. */
export function useLivePage(): UseLivePageResult {
  const { t, locale } = useTranslation();
  const client = useQueryClient();
  const form = useLiveStartForm();
  const history = useLiveHistory();
  const historyActions = useLiveHistoryActions();
  const usage = useLiveUsage();
  const access = useFeatureAccess(ProductFeature.LIVE_VIDEOS);
  const view = resolveFeaturePageView(access, {
    isLoading: history.isLoading,
    isError: history.isError,
    count: history.items.length,
  });
  const [sessionInput, setSessionInput] = useState<LiveCreateSessionInput | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const { buildSessionInput } = form;
  const summary = useLiveSummaryStart(form, usage, setSessionInput);
  // A summary's history shows its cards as offsets into the video, as the modal did (2026-11-29).
  const detailClockOrigin = useMemo(
    () => liveHistoryClockOrigin(history.items.find((item) => item.id === detailId)),
    [history.items, detailId],
  );

  const start = useCallback((): void => {
    const input = buildSessionInput();
    if (input !== null) {
      setSessionInput(input);
    }
  }, [buildSessionInput]);
  const closeModal = useCallback((): void => {
    setSessionInput(null);
    // What was watched is now in history, and the minutes moved.
    void client.invalidateQueries({ queryKey: queryKeys.live.history() });
    void client.invalidateQueries({ queryKey: queryKeys.live.usage() });
  }, [client]);

  return {
    t,
    locale,
    form,
    history,
    historyActions,
    usage,
    sessionInput,
    detailId,
    detailClockOrigin,
    start,
    closeModal,
    summary,
    access,
    view,
    openDetail: setDetailId,
    closeDetail: () => setDetailId(null),
  };
}
