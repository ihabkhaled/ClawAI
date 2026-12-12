import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import {
  PRIVACY_CLASS_LABEL_KEYS,
  ROUTER_LIFECYCLE_LABEL_KEYS,
} from '@/constants/code-label.constants';
import { MODEL_COST_CLASS_LABEL_KEYS } from '@/constants/model-cost-class.constants';
import { QUALITY_TIER_LABEL_KEYS } from '@/constants/ui-text-label.constants';
import { useTranslation } from '@/lib/i18n';
import type { RouterModelRowProps } from '@/types/router-model-components.types';
import { codeLabel, routerProviderName } from '@/utilities/code-label.utility';
import { formatMilliseconds } from '@/utilities/format-duration.utility';

export function RouterModelRow({
  row,
  onSelect,
  providerName = routerProviderName,
}: RouterModelRowProps): ReactElement {
  const { t, locale } = useTranslation();
  return (
    <tr
      className="border-border hover:bg-muted/40 touch:block touch:rounded-lg touch:border cursor-pointer border-b transition-colors"
      onClick={() => onSelect(row.id)}
    >
      <td
        data-label={t('routing.models.columnModelKey')}
        className="touch:before:text-muted-foreground touch:grid touch:grid-cols-[auto_minmax(0,1fr)] touch:gap-3 touch:text-end touch:before:text-start touch:before:text-xs touch:before:font-normal touch:before:content-[attr(data-label)] px-3 py-2 font-medium"
      >
        <div className="flex min-w-0 flex-col gap-1">
          <span>{row.displayName}</span>
          <span className="text-muted-foreground text-xs break-all">{row.modelKey}</span>
        </div>
      </td>
      <td
        data-label={t('routing.models.columnProvider')}
        className="touch:before:text-muted-foreground touch:flex touch:justify-between touch:gap-3 touch:before:text-xs touch:before:content-[attr(data-label)] px-3 py-2 text-sm"
      >
        <bdi>{providerName(row.provider)}</bdi>
      </td>
      <td
        data-label={t('routing.models.columnLifecycle')}
        className="touch:before:text-muted-foreground touch:flex touch:flex-wrap touch:justify-end touch:gap-1 touch:before:me-auto touch:before:text-xs touch:before:content-[attr(data-label)] px-3 py-2"
      >
        <Badge variant={row.lifecycle === 'ACTIVE' ? 'default' : 'secondary'}>
          {codeLabel(ROUTER_LIFECYCLE_LABEL_KEYS, row.lifecycle, t)}
        </Badge>
        {row.isRouterOnly ? (
          <Badge variant="outline" className="ms-1">
            {t('routing.models.routerOnlyRouter')}
          </Badge>
        ) : null}
        {row.isLocal ? (
          <Badge variant="outline" className="ms-1">
            {t('routing.models.localBadge')}
          </Badge>
        ) : null}
      </td>
      <td
        data-label={t('routing.models.columnQuality')}
        className="touch:before:text-muted-foreground touch:flex touch:justify-between touch:gap-3 touch:before:text-xs touch:before:content-[attr(data-label)] px-3 py-2 text-sm"
      >
        {codeLabel(QUALITY_TIER_LABEL_KEYS, row.qualityTier, t)}
      </td>
      <td
        data-label={t('routing.models.columnCost')}
        className="touch:before:text-muted-foreground touch:flex touch:justify-between touch:gap-3 touch:before:text-xs touch:before:content-[attr(data-label)] px-3 py-2 text-sm"
      >
        {row.costClass !== null
          ? `${codeLabel(MODEL_COST_CLASS_LABEL_KEYS, row.costClass, t)} (${row.costConfidenceKey === null ? '?' : t(row.costConfidenceKey)})`
          : '—'}
      </td>
      <td
        data-label={t('routing.models.columnLatency')}
        className="touch:before:text-muted-foreground touch:flex touch:justify-between touch:gap-3 touch:before:text-xs touch:before:content-[attr(data-label)] px-3 py-2 text-sm"
      >
        {row.latencyP95Ms !== null ? formatMilliseconds(row.latencyP95Ms, locale) : '—'}
      </td>
      <td
        data-label={t('routingPlayground.result.privacy')}
        className="touch:before:text-muted-foreground touch:flex touch:justify-between touch:gap-3 touch:before:text-xs touch:before:content-[attr(data-label)] px-3 py-2 text-sm"
      >
        {codeLabel(PRIVACY_CLASS_LABEL_KEYS, row.privacy, t)}
      </td>
    </tr>
  );
}
