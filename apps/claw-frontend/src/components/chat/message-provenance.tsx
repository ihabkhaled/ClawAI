import { ChevronDown, ChevronUp, Info } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ROUTING_MODE_LABEL_KEYS } from '@/constants';
import {
  PROGRESS_STATUS_LABEL_KEYS,
  ROUTE_STAGE_LABEL_KEYS,
} from '@/constants/code-label.constants';
import { providerDisplayName } from '@/constants/connector.constants';
import { useToggle } from '@/hooks/common/use-toggle';
import { useResearchProviderKinds } from '@/hooks/research/use-research-provider-kinds';
import { useTranslation } from '@/lib/i18n';
import type { MessageProvenanceProps } from '@/types';
import type { ResearchRoadmapSummary } from '@/types/research-notice.types';
import { estimateCost, formatMilliseconds } from '@/utilities';
import { codeLabel } from '@/utilities/code-label.utility';
import { internalProviderLabel, isInternalProvider } from '@/utilities/message-model-label.utility';
import { researchRoadmapLine } from '@/utilities/research-evidence-label.utility';

export function MessageProvenance({ message }: MessageProvenanceProps) {
  const { t, locale } = useTranslation();
  const { kinds } = useResearchProviderKinds();
  const { isOpen: isExpanded, toggle: toggleExpanded } = useToggle(false);
  const metadata = message.metadata as Record<string, unknown> | null;
  const routeRoadmap = metadata?.['routeRoadmap'] as
    | {
        routerModel?: string | null;
        research?: ResearchRoadmapSummary | null;
        finalDisplayName?: string | null;
        finalProvider?: string | null;
        finalModel?: string | null;
        steps?: Array<{
          stage?: string;
          provider?: string;
          model?: string;
          displayName?: string | null;
          description?: string | null;
        }>;
      }
    | undefined;
  const progressSummary = Array.isArray(metadata?.['progressSummary'])
    ? (metadata['progressSummary'] as Array<{
        label?: string;
        description?: string | null;
        actorType?: string;
        actorName?: string | null;
        status?: string;
      }>)
    : [];
  const routePath = Array.isArray(routeRoadmap?.steps)
    ? routeRoadmap.steps
        .map((step) => {
          const stagePrefix =
            typeof step.stage === 'string'
              ? `${codeLabel(ROUTE_STAGE_LABEL_KEYS, step.stage, t)}: `
              : '';
          const unknown = t('codeLabels.messageDetails.unknown');
          if (isInternalProvider(step.provider)) {
            return `${stagePrefix}${internalProviderLabel(step.provider, t)}`;
          }
          const display = step.displayName ?? step.model ?? unknown;
          const provider = step.provider ?? unknown;
          return `${stagePrefix}${provider}/${display}`;
        })
        .join(' -> ')
    : null;
  const researchSummary = routeRoadmap?.research ?? null;

  const hasProvenance =
    routeRoadmap !== undefined ||
    message.provider !== null ||
    message.model !== null ||
    message.latencyMs !== null ||
    message.inputTokens !== null ||
    message.outputTokens !== null;

  if (!hasProvenance) {
    return null;
  }

  const cost = estimateCost(message.provider, message.inputTokens, message.outputTokens);

  return (
    <div className="mt-1">
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground h-6 gap-1 px-1.5 text-xs"
        onClick={toggleExpanded}
        aria-label={t('chat.toggleProvenance')}
      >
        <Info className="h-3 w-3" />
        {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </Button>

      {isExpanded ? (
        <div className="bg-card mt-1 rounded-md border p-2.5 text-xs">
          <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
            {message.provider !== null ? (
              <div>
                <span className="text-muted-foreground">{t('chat.provenanceProvider')}: </span>
                <Badge variant="outline" className="text-xs">
                  {isInternalProvider(message.provider)
                    ? internalProviderLabel(message.provider, t)
                    : providerDisplayName(message.provider)}
                </Badge>
              </div>
            ) : null}

            {message.model !== null && !isInternalProvider(message.provider) ? (
              <div>
                <span className="text-muted-foreground">{t('chat.provenanceModel')}: </span>
                <Badge variant="outline" className="text-xs">
                  {message.model}
                </Badge>
              </div>
            ) : null}

            {routeRoadmap?.routerModel ? (
              <div className="col-span-2">
                <span className="text-muted-foreground">
                  {t('codeLabels.messageDetails.routerModel')}:{' '}
                </span>
                <Badge variant="outline" className="text-xs">
                  {routeRoadmap.routerModel}
                </Badge>
              </div>
            ) : null}

            {routePath ? (
              <div className="col-span-2">
                <span className="text-muted-foreground">
                  {t('codeLabels.messageDetails.routePath')}:{' '}
                </span>
                <bdi>{routePath}</bdi>
              </div>
            ) : null}

            {researchSummary ? (
              <div className="col-span-2">
                <span className="text-muted-foreground">
                  {t('researchNotice.provenance.label')}:{' '}
                </span>
                <span>{researchRoadmapLine(researchSummary, t, locale, kinds)}</span>
              </div>
            ) : null}

            {progressSummary.length > 0 ? (
              <div className="col-span-2">
                <span className="text-muted-foreground">
                  {t('codeLabels.messageDetails.progressSummary')}:{' '}
                </span>
                <div className="mt-1 flex flex-col gap-1">
                  {progressSummary.map((step, index) => (
                    <div
                      key={`${step.label ?? 'step'}-${String(index)}`}
                      className="border-border/60 rounded-md border px-2 py-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-foreground font-medium">
                          {step.label ?? t('codeLabels.messageDetails.step')}
                        </span>
                        <Badge variant="outline" className="touch:text-xs text-[10px]">
                          {codeLabel(PROGRESS_STATUS_LABEL_KEYS, step.status ?? 'completed', t)}
                        </Badge>
                      </div>
                      {typeof step.description === 'string' && step.description.length > 0 ? (
                        <div className="text-muted-foreground">{step.description}</div>
                      ) : null}
                      {typeof step.actorName === 'string' && step.actorName.length > 0 ? (
                        <div className="text-muted-foreground">
                          {t('codeLabels.messageDetails.actor')}: <bdi>{step.actorName}</bdi>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {message.latencyMs !== null ? (
              <div>
                <span className="text-muted-foreground">{t('chat.provenanceLatency')}: </span>
                <span>{formatMilliseconds(message.latencyMs, locale)}</span>
              </div>
            ) : null}

            {message.inputTokens !== null ? (
              <div>
                <span className="text-muted-foreground">{t('chat.provenanceInputTokens')}: </span>
                <span>{message.inputTokens.toLocaleString(locale)}</span>
              </div>
            ) : null}

            {message.outputTokens !== null ? (
              <div>
                <span className="text-muted-foreground">{t('chat.provenanceOutputTokens')}: </span>
                <span>{message.outputTokens.toLocaleString(locale)}</span>
              </div>
            ) : null}

            {cost !== null ? (
              <div>
                <span className="text-muted-foreground">{t('chat.provenanceEstimatedCost')}: </span>
                <span>{cost}</span>
              </div>
            ) : null}

            {message.routingMode !== null ? (
              <div>
                <span className="text-muted-foreground">{t('chat.provenanceRoutingMode')}: </span>
                <span>{codeLabel(ROUTING_MODE_LABEL_KEYS, message.routingMode, t)}</span>
              </div>
            ) : null}

            <div>
              <span className="text-muted-foreground">{t('chat.provenanceFallbackUsed')}: </span>
              <span>{t(message.usedFallback ? 'chat.provenanceYes' : 'chat.provenanceNo')}</span>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
