import {
  DEEP_RESEARCH_OWNERSHIP_KEYS,
  DEEP_RESEARCH_ROUTE_KEYS,
} from '@/constants/deep-research-chat.constants';
import {
  DeepResearchReadRoute,
  DeepResearchSourceOwnership,
} from '@/enums/deep-research-chat.enum';
import { useTranslation } from '@/lib/i18n';
import type { DeepResearchSourceRowProps } from '@/types/deep-research-chat.types';
import { sourceTypeKeyOf } from '@/utilities/deep-research-chat.utility';

/** One source: its title and link, who stands behind it, and how it was read. */
export function DeepResearchSourceRow({ source }: DeepResearchSourceRowProps): React.ReactElement {
  const { t } = useTranslation();
  const showOwnership = source.ownershipLabel !== DeepResearchSourceOwnership.UNKNOWN;
  const typeKey = sourceTypeKeyOf(source.sourceType);
  const showRoute = source.readRoute !== DeepResearchReadRoute.LIVE;
  return (
    <li className="flex min-w-0 flex-col gap-0.5 text-sm">
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="text-primary min-w-0 [overflow-wrap:anywhere] hover:underline"
      >
        [{source.index}] {source.title ?? source.host}
      </a>
      <span className="text-muted-foreground flex flex-wrap gap-x-2 text-xs">
        <bdi>{source.host}</bdi>
        {typeKey === null ? null : <span>{t(typeKey)}</span>}
        {showOwnership ? (
          <span>
            {t(DEEP_RESEARCH_OWNERSHIP_KEYS[source.ownershipLabel])}
            {source.ownershipSource === null || source.ownershipSource === undefined ? null : (
              <>
                {' '}
                (<bdi>{source.ownershipSource}</bdi>)
              </>
            )}
          </span>
        ) : null}
        {source.openFailed === true ? (
          <span className="text-destructive">{t('deepResearchChat.report.notOpened')}</span>
        ) : null}
        {showRoute ? <span>{t(DEEP_RESEARCH_ROUTE_KEYS[source.readRoute])}</span> : null}
        {source.language !== null ? <span>{source.language}</span> : null}
      </span>
    </li>
  );
}
