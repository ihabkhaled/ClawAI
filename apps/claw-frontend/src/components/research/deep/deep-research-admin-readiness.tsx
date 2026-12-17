import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  DEEP_RESEARCH_CHECK_COLORS,
  DEEP_RESEARCH_CHECK_ICONS,
} from '@/constants/deep-research-hub.constants';
import type { DeepResearchAdminReadinessProps } from '@/types/deep-research-hub.types';
import { isReady, readinessOf } from '@/utilities/deep-research-hub.utility';

/** The launch checklist: keys stored, models set, the worker alive and the main switch. */
export function DeepResearchAdminReadiness({
  t,
  locale,
  facts,
}: DeepResearchAdminReadinessProps): React.ReactElement {
  const checks = readinessOf(facts, t, locale);
  return (
    <Card data-testid="deep-hub-readiness">
      <CardHeader>
        <CardTitle>{t('deepResearchHub.readiness.title')}</CardTitle>
        <CardDescription data-testid="deep-hub-ready-summary">
          {isReady(checks)
            ? t('deepResearchHub.readiness.ready')
            : t('deepResearchHub.readiness.notReady')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="space-y-2">
          {checks.map((check) => {
            const Icon = DEEP_RESEARCH_CHECK_ICONS[check.state];
            return (
              <li
                key={check.id}
                className="flex items-start gap-2 text-sm"
                data-testid={`deep-hub-check-${check.id}`}
                data-state={check.state}
              >
                <Icon
                  className={`mt-0.5 size-4 shrink-0 ${DEEP_RESEARCH_CHECK_COLORS[check.state]}`}
                  aria-hidden="true"
                />
                <span className="sr-only">{t(`deepResearchHub.readiness.${check.state}`)}: </span>
                <span className="min-w-0 break-words" dir="auto">
                  {check.text}
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}
