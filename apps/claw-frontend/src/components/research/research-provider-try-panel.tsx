'use client';

import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderTryPanelProps } from '@/types/research-provider-template.types';

/** The fixed sentence the provider was asked, and the first results it gave (title, address, snippet). */
export function ResearchProviderTryPanel({
  result,
  isPending,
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
        <p role="alert" className="text-destructive">
          {t('researchProviderTemplates.tryFail')}
        </p>
      )}
      {result.ok && result.results.length === 0 ? (
        <p>{t('researchProviderTemplates.tryEmpty')}</p>
      ) : null}
      <ol className="flex list-decimal flex-col gap-2 ps-5">
        {result.results.map((item) => (
          <li key={item.url} className="[overflow-wrap:anywhere]">
            <span className="font-medium">{item.title}</span>
            <br />
            <span dir="ltr" className="text-muted-foreground text-xs">
              {item.url}
            </span>
            {item.snippet !== null ? <p className="text-xs">{item.snippet}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
