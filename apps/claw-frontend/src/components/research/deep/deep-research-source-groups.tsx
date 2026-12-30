import { ExternalLink } from 'lucide-react';

import {
  DEEP_RESEARCH_OWNERSHIP_LABEL_KEYS,
  DEEP_RESEARCH_READ_ROUTE_LABEL_KEYS,
  DEEP_RESEARCH_SOURCE_TYPE_LABEL_KEYS,
} from '@/constants/deep-research-jobs.constants';
import type { DeepResearchSourceGroupsProps } from '@/types/deep-research-jobs.types';
import {
  deepSourcesListed,
  deepSourcesNotOpened,
  groupDeepSources,
} from '@/utilities/deep-research-jobs.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * The sources of a job: by type, then by language. Each shows how it was read and, only when the
 * job recorded where the claim comes from, its ownership label. Pages that could not be opened
 * are listed apart, so nobody thinks they were read. Titles are web text and stay plain text.
 */
export function DeepResearchSourceGroups({
  t,
  sources,
}: DeepResearchSourceGroupsProps): React.ReactElement {
  const groups = groupDeepSources(deepSourcesListed(sources));
  const notOpened = deepSourcesNotOpened(sources);
  return (
    <section
      className="flex flex-col gap-4"
      data-testid="deep-sources"
      aria-labelledby="deep-sources-title"
    >
      <h3 id="deep-sources-title" className="text-base font-semibold">
        {t('deepResearchJobs.detail.sources')}
      </h3>
      {groups.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('deepResearchJobs.detail.noSources')}</p>
      ) : null}
      {groups.map((group) => (
        <div
          key={group.type}
          className="flex flex-col gap-2"
          data-testid={`deep-sources-${group.type}`}
        >
          <h4 className="text-sm font-semibold">
            {t(DEEP_RESEARCH_SOURCE_TYPE_LABEL_KEYS[group.type])}
          </h4>
          {group.languages.map((entry) => (
            <div key={entry.language ?? 'none'} className="flex flex-col gap-1">
              <p className="text-muted-foreground text-xs" dir="ltr">
                {entry.language === null
                  ? t('deepResearchJobs.detail.languageUnknown')
                  : entry.language.toUpperCase()}
              </p>
              <ul className="flex flex-col gap-1">
                {entry.sources.map((source) => (
                  <li key={source.id} className="min-w-0 text-sm break-words">
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      dir={resolveTextDirection(source.title ?? source.host)}
                      className="text-primary inline-flex items-center gap-1 underline"
                    >
                      {source.title ?? source.host}
                      <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                    </a>
                    <span className="text-muted-foreground ms-2 text-xs">
                      {source.host} · {t(DEEP_RESEARCH_READ_ROUTE_LABEL_KEYS[source.readRoute])}
                      {source.ownershipLabel === null
                        ? ''
                        : ` · ${t(DEEP_RESEARCH_OWNERSHIP_LABEL_KEYS[source.ownershipLabel])}${
                            source.ownershipSource === null ? '' : ` (${source.ownershipSource})`
                          }`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ))}
      {notOpened.length === 0 ? null : (
        <div className="flex flex-col gap-2" data-testid="deep-sources-not-opened">
          <h4 className="text-sm font-semibold">{t('deepResearchJobs.detail.notOpened')}</h4>
          <p className="text-muted-foreground text-xs">
            {t('deepResearchJobs.detail.notOpenedHint')}
          </p>
          <ul className="flex flex-col gap-1">
            {notOpened.map((source) => (
              <li key={source.id} className="min-w-0 text-sm break-words" dir="ltr">
                <span className="text-muted-foreground">{source.host}</span>
                {source.failureCode === null ? null : (
                  <span className="text-muted-foreground ms-2 font-mono text-xs">
                    {source.failureCode}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
