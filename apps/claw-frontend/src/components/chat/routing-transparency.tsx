import { ChevronDown, ChevronUp } from 'lucide-react';

import { RoutingBadge } from '@/components/chat/routing-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CONFIDENCE_LABEL_KEYS, PRIVACY_CLASS_LABEL_KEYS } from '@/constants/code-label.constants';
import { providerDisplayName } from '@/constants/connector.constants';
import { MODEL_COST_CLASS_LABEL_KEYS } from '@/constants/model-cost-class.constants';
import { useToggle } from '@/hooks/common/use-toggle';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { RoutingTransparencyProps } from '@/types';
import { getConfidenceClass, getConfidenceLabel } from '@/utilities';
import { codeLabel } from '@/utilities/code-label.utility';

export function RoutingTransparency({ decision }: RoutingTransparencyProps) {
  const { t } = useTranslation();
  const { isOpen: isExpanded, toggle: toggleExpanded } = useToggle(false);

  return (
    <div className="bg-card mt-1 rounded-md border p-2 text-xs">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline">{providerDisplayName(decision.selectedProvider)}</Badge>
        <Badge variant="outline">{decision.selectedModel}</Badge>
        <RoutingBadge mode={decision.routingMode} />
        <span className={cn('font-medium', getConfidenceClass(decision.confidence))}>
          {decision.confidence === null
            ? '—'
            : codeLabel(CONFIDENCE_LABEL_KEYS, getConfidenceLabel(decision.confidence), t)}
          {decision.confidence !== null ? ` (${Math.round(decision.confidence * 100)}%)` : ''}
        </span>
        {decision.reasonTags.map((tag) => (
          <Badge key={tag} variant="secondary" className="text-xs">
            {tag}
          </Badge>
        ))}
        <Button variant="ghost" size="sm" className="ms-auto h-6 px-1" onClick={toggleExpanded}>
          {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
        </Button>
      </div>

      {isExpanded ? (
        <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 border-t pt-2 text-xs">
          <div>
            <span className="text-muted-foreground">{t('routingPlayground.result.privacy')}: </span>
            <span>{codeLabel(PRIVACY_CLASS_LABEL_KEYS, decision.privacyClass ?? '—', t)}</span>
          </div>
          <div>
            <span className="text-muted-foreground">
              {t('codeLabels.registry.drawer.costClass')}:{' '}
            </span>
            <span>{codeLabel(MODEL_COST_CLASS_LABEL_KEYS, decision.costClass ?? '—', t)}</span>
          </div>
          <div>
            <span className="text-muted-foreground">
              {t('codeLabels.messageDetails.fallbackProvider')}:{' '}
            </span>
            <span>
              {decision.fallbackProvider
                ? providerDisplayName(decision.fallbackProvider)
                : t('codeLabels.messageDetails.none')}
            </span>
          </div>
          <div>
            <span className="text-muted-foreground">
              {t('codeLabels.messageDetails.fallbackModel')}:{' '}
            </span>
            <span>{decision.fallbackModel ?? t('codeLabels.messageDetails.none')}</span>
          </div>
          <div className="col-span-2">
            <span className="text-muted-foreground">
              {t('codeLabels.messageDetails.decisionId')}:{' '}
            </span>
            <span className="font-mono">{decision.id}</span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
