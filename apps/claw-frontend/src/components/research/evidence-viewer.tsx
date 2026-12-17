'use client';

import { ExternalLink, Search } from 'lucide-react';

import { ResearchNoticeLine } from '@/components/research/research-notice-line';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useResearchProviderKinds } from '@/hooks/research/use-research-provider-kinds';
import type { EvidenceViewerProps } from '@/types';
import { previewSnippet } from '@/utilities/evidence-snippet.utility';
import { describeFetchStrategy } from '@/utilities/narration.utility';
import {
  researchModeLabel,
  researchProviderLabel,
  researchSourceLabel,
  researchToolsLabel,
} from '@/utilities/research-evidence-label.utility';
import { researchRunWorkflowLabel } from '@/utilities/research-run.utility';
import { describeResearchWarnings } from '@/utilities/research-warning.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

export function EvidenceViewer({
  bundle,
  t,
  locale,
  maxSnippetChars,
}: EvidenceViewerProps): React.ReactElement | null {
  const { kinds } = useResearchProviderKinds();
  if (bundle === null) {
    return null;
  }
  return (
    <Card className="max-w-full min-w-0 overflow-hidden">
      <CardHeader className="flex flex-row items-start gap-3 space-y-0">
        <Search className="text-primary mt-1 size-4" />
        <div className="min-w-0 flex-1">
          <CardTitle className="text-sm">{t('research.evidence.title')}</CardTitle>
          <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-2 text-xs">
            <Badge variant="outline" className="touch:text-xs text-[10px]">
              {researchRunWorkflowLabel(bundle.workflow, t)}
            </Badge>
            <Badge variant="outline" className="touch:text-xs text-[10px]">
              {researchModeLabel(bundle.mode, t)}
            </Badge>
            {bundle.requestedModel !== null ? (
              <span>
                {t('research.evidence.requestedModel')}: {bundle.requestedModel}
              </span>
            ) : null}
            <span>
              {t('research.evidence.toolsUsed')}:{' '}
              {researchToolsLabel(bundle.toolsUsed, t, locale, kinds)}
            </span>
          </div>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        {bundle.items.length === 0 ? (
          <p className="text-muted-foreground text-xs">{t('research.evidence.empty')}</p>
        ) : (
          <ol className="flex flex-col gap-2 text-sm">
            {bundle.items.map((item, index) => (
              <li
                key={item.id}
                className="flex max-w-full min-w-0 flex-col gap-1 rounded border p-2"
              >
                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-mono text-xs">[{index + 1}]</span>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="ltr"
                    className="text-primary touch:min-h-11 touch:items-center inline-flex max-w-full min-w-0 items-start gap-1 text-xs break-all hover:underline"
                  >
                    {item.url}
                    <ExternalLink className="mt-0.5 size-3 shrink-0" />
                  </a>
                </div>
                <div
                  dir={resolveTextDirection(item.title ?? '')}
                  className="text-sm font-medium break-words"
                >
                  {item.title ?? t('research.evidence.noTitle')}
                </div>
                <div
                  dir={resolveTextDirection(item.snippet)}
                  className="text-muted-foreground text-xs break-words"
                >
                  {previewSnippet(item.snippet, maxSnippetChars)}
                </div>
                <div className="text-muted-foreground touch:text-xs flex flex-wrap gap-2 text-[10px]">
                  <span>{researchSourceLabel(item.source, t)}</span>
                  {item.fetch !== undefined ? (
                    <Badge
                      variant="outline"
                      className="touch:text-xs text-[10px]"
                      data-testid="fetch-strategy-chip"
                    >
                      {t('narration.strategyLabel')} {describeFetchStrategy(item.fetch.strategy, t)}
                    </Badge>
                  ) : null}
                  {item.providerKind !== null &&
                  researchProviderLabel(item.providerKind, kinds) !== null ? (
                    <span>• {researchProviderLabel(item.providerKind, kinds)}</span>
                  ) : null}
                  <span>
                    • {t('research.evidence.confidence')}: {(item.confidence * 100).toFixed(0)}%
                  </span>
                </div>
              </li>
            ))}
          </ol>
        )}
        {bundle.warnings.length > 0 ? (
          <div className="max-w-full min-w-0 rounded border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
            <div className="mb-1 font-medium">{t('research.evidence.warnings')}</div>
            <ul className="list-inside list-disc space-y-1">
              {describeResearchWarnings(bundle.warnings, t).map((notice) => (
                <li key={`${notice.text}-${notice.detail}`} className="[overflow-wrap:anywhere]">
                  <ResearchNoticeLine text={notice.text} detail={notice.detail} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
