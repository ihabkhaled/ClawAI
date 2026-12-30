import { useMutation } from '@tanstack/react-query';
import { useCallback, useState } from 'react';

import { PlanFeature, ResearchMode } from '@/enums';
import { useDeepResearchHandover } from '@/hooks/research/use-deep-research-handover';
import { useTranslation } from '@/lib/i18n';
import { chatRepository } from '@/repositories/chat/chat.repository';
import type { ParallelRequest, UseParallelCompareReturn } from '@/types';
import { detectPlanFeatureGate, logger, showToast } from '@/utilities';
import { resolveChatLimitNotice } from '@/utilities/chat-limit-notice.utility';
import { readDeepResearchApiCode } from '@/utilities/deep-research-chat.utility';
import { withoutDeepResearchStart } from '@/utilities/deep-research-surface.utility';

export function useParallelCompare(): UseParallelCompareReturn {
  const { t } = useTranslation();
  const [upgradeFeature, setUpgradeFeature] = useState<PlanFeature | null>(null);
  const { handOver, reportRefusal } = useDeepResearchHandover();

  const mutation = useMutation({
    mutationFn: (data: ParallelRequest) => {
      logger.info({
        component: 'parallel-compare',
        action: 'send-parallel-start',
        message: 'Sending parallel compare request',
        details: { modelCount: data.models.length },
      });
      return chatRepository.sendParallel(data);
    },
    onSuccess: (data) => {
      setUpgradeFeature(null);
      // A Deep research start lives in the thread page: no polling here.
      if (handOver(data)) {
        return;
      }
      logger.info({
        component: 'parallel-compare',
        action: 'send-parallel-success',
        message: 'Parallel compare started, polling for results',
        details: { threadId: data.threadId },
      });
    },
    onError: (error: Error, variables) => {
      logger.error({
        component: 'parallel-compare',
        action: 'send-parallel-error',
        message: error.message,
      });
      // A Deep research refusal reads as in chat, not as a plan upgrade prompt.
      if (readDeepResearchApiCode(error) !== null) {
        reportRefusal(error);
        return;
      }
      // Detect plan-feature 403s and surface a tailored upgrade CTA instead
      // of a generic toast. Priority order mirrors the BE assertCompareAccess
      // gate order: critic > judge > research > compare. The user upgrades to
      // unlock the most specific feature they tried to use.
      const requestedFeatures: PlanFeature[] = [];
      if (variables.criticEnabled === true) {
        requestedFeatures.push(PlanFeature.ALLOW_CRITIC_REVIEW);
      }
      if (variables.judgeEnabled === true) {
        requestedFeatures.push(PlanFeature.ALLOW_JUDGE_MODE);
      }
      if (variables.researchMode !== undefined && variables.researchMode !== ResearchMode.NONE) {
        requestedFeatures.push(PlanFeature.ALLOW_RESEARCH_MODE);
      }
      requestedFeatures.push(PlanFeature.ALLOW_COMPARE_MODE);

      const gate = detectPlanFeatureGate(error, requestedFeatures);
      if (gate !== null) {
        setUpgradeFeature(gate);
        return;
      }
      // A plan limit stays on the page as the card a thread shows, not a toast.
      if (resolveChatLimitNotice(error) !== null) {
        reportRefusal(error);
        return;
      }
      showToast.apiError(error, t('compare.compareFailed'), { translate: t });
    },
  });

  const clearUpgradeFeature = useCallback((): void => {
    setUpgradeFeature(null);
  }, []);

  return {
    send: mutation.mutate,
    result: withoutDeepResearchStart(mutation.data),
    isPending: mutation.isPending,
    isError: mutation.isError,
    upgradeFeature,
    clearUpgradeFeature,
  };
}
