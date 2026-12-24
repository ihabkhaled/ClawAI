import { type HighlightCategory, ProductFeature } from '@claw/shared-types';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';

import { ROUTES } from '@/constants/routes.constants';
import { ChatLimitKind } from '@/enums/chat-limit-kind.enum';
import { HighlightClipSort } from '@/enums/highlight.enum';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';
import { useHighlightJob } from '@/hooks/highlights/use-highlight-job';
import { useHighlightJobActions } from '@/hooks/highlights/use-highlight-job-actions';
import { useHighlightJobDelete } from '@/hooks/highlights/use-highlight-job-delete';
import { useHighlightTiktokEntry } from '@/hooks/highlights/use-highlight-tiktok-entry';
import { useEntitlements } from '@/hooks/plans/use-entitlements';
import { useTranslation } from '@/lib/i18n';
import type { HighlightPublishTarget, UseHighlightJobPageResult } from '@/types/highlight.types';
import { resolveExhaustedQuotaNotice } from '@/utilities/chat-limit-notice.utility';
import {
  filterAndSortHighlightClips,
  highlightClipCategories,
} from '@/utilities/highlight-clip.utility';

/** Controller for /highlights/[jobId]: progress, then the clips. One player at a time. */
export function useHighlightJobPage(): UseHighlightJobPageResult {
  const jobId = useParams<{ jobId: string }>().jobId;
  const { t, locale } = useTranslation();
  const router = useRouter();
  const config = useHighlightConfig();
  const access = useFeatureAccess(ProductFeature.HIGHLIGHTS);
  const data = useHighlightJob(jobId);
  const { entitlements } = useEntitlements();
  const actions = useHighlightJobActions(jobId, data.job, config.config, t);
  const deletion = useHighlightJobDelete(t, () => router.push(ROUTES.HIGHLIGHTS));
  const tiktok = useHighlightTiktokEntry(
    data.job,
    access.canCreate && config.config?.featureAvailable === true,
  );
  const [sort, setSort] = useState(HighlightClipSort.RANK);
  const [category, setCategory] = useState<HighlightCategory | null>(null);
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [publishTarget, setPublishTarget] = useState<HighlightPublishTarget | null>(null);

  return {
    access,
    t,
    locale,
    config,
    data,
    actions,
    deletion,
    sort,
    setSort,
    category,
    setCategory,
    visibleClips: filterAndSortHighlightClips(data.clips, sort, category),
    categories: highlightClipCategories(data.clips),
    playingClipId,
    setPlayingClipId,
    publishTarget,
    openPublish: setPublishTarget,
    closePublish: () => setPublishTarget(null),
    tiktok,
    // The month's usage limit blocks every resume, whatever paused the job (REQ-QUOTA-001).
    isUsageLimitReached:
      resolveExhaustedQuotaNotice(entitlements?.quota)?.kind === ChatLimitKind.PlanUsage,
  };
}
