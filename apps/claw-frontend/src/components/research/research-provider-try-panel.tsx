'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderTryPanelProps } from '@/types/research-provider-template.types';

/** The fixed sentence the provider was asked, and the first results it gave (title, address, snippet). */
export function ResearchProviderTryPanel({
  result,
  isPending,
  sample = '',
  onSampleChange,
  onTry,
}: ResearchProviderTryPanelProps): React.ReactElement | null {
  const { t } = useTranslation();
  if (isPending) {
    return (
      <p role="status" className="text-muted-foreground text-sm">
        {t('researchProviderTemplates.trying')}
      </p>
    );
  }
  if (result === null) {
    return null;
  }
  return (
    <section
      aria-label={t('researchProviderTemplates.tryTitle', { query: result.query })}
      className="border-muted bg-muted/40 flex flex-col gap-2 rounded border p-3 text-sm"
    >
      <p className="font-medium">
        {t('researchProviderTemplates.tryTitle', { query: result.query })}
      </p>
      {result.ok ? (
        <p role="status">{t('researchProviderTemplates.tryOk', { ms: result.latencyMs })}</p>
      ) : (
        <div role="alert" className="text-destructive">
          <p>{t('researchProviderTemplates.tryFail')}</p>
          {result.reason === undefined ? null : (
            <p dir="auto" className="text-xs [overflow-wrap:anywhere]">
              {result.reason}
            </p>
          )}
        </div>
      )}
      {result.ok && result.results.length === 0 ? (
        <p>{t('researchProviderTemplates.tryEmpty')}</p>
      ) : null}
      <ol className="flex list-decimal flex-col gap-2 ps-5">
        {result.results.map((item, index) => (
          <li key={`${String(index)}-${item.url}`} className="[overflow-wrap:anywhere]">
            <span className="font-medium">{item.title}</span>
            {item.url === '' ? null : (
              <>
                <br />
                <span dir="ltr" className="text-muted-foreground text-xs">
                  {item.url}
                </span>
              </>
            )}
            {item.snippet !== null ? <p className="text-xs">{item.snippet}</p> : null}
          </li>
        ))}
      </ol>
      {onSampleChange === undefined ? null : (
        <div className="flex flex-col gap-1">
          <label htmlFor="rpt-sample" className="text-xs font-medium">
            {t('researchProviderTemplates.trySampleLabel')}
          </label>
          <div className="flex gap-2">
            <Input
              id="rpt-sample"
              dir="auto"
              maxLength={300}
              value={sample}
              placeholder={result.query}
              onChange={(event) => onSampleChange(event.target.value)}
            />
            {onTry === undefined ? null : (
              <Button type="button" variant="outline" size="sm" onClick={onTry}>
                {t('researchProviderTemplates.tryButton')}
              </Button>
            )}
          </div>
          <p className="text-muted-foreground text-xs">
            {t('researchProviderTemplates.trySampleHint')}
          </p>
        </div>
      )}
    </section>
  );
}
