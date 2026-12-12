'use client';

import { X } from 'lucide-react';
import type { ReactElement } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  COST_CONFIDENCE_LABEL_KEYS,
  DOMAIN_TAG_LABEL_KEYS,
  LATENCY_CLASS_LABEL_KEYS,
  MODALITY_LABEL_KEYS,
  PRIVACY_CLASS_LABEL_KEYS,
  ROUTER_LIFECYCLE_LABEL_KEYS,
} from '@/constants/code-label.constants';
import { MODEL_COST_CLASS_LABEL_KEYS } from '@/constants/model-cost-class.constants';
import { QUALITY_TIER_LABEL_KEYS } from '@/constants/ui-text-label.constants';
import { DomainTag, RouterModelLifecycle } from '@/enums/router-models.enum';
import { useRouterModelDetail } from '@/hooks/routing/use-router-model-detail';
import { useRouterModelOverrides } from '@/hooks/routing/use-router-model-overrides';
import { useTranslation } from '@/lib/i18n';
import type { TranslateFunction } from '@/types/i18n.types';
import type {
  RouterModelDetailDrawerProps,
  RouterModelDetailRowProps,
} from '@/types/router-model-components.types';
import type { RouterAdminOverride } from '@/types/router-models.types';
import { codeLabel, routerProviderName } from '@/utilities/code-label.utility';
import { formatMilliseconds } from '@/utilities/format-duration.utility';
import { formatLocalList } from '@/utilities/list-format.utility';
import { formatParameterCountDetail } from '@/utilities/model-scale.utility';

export function RouterModelDetailDrawer({
  modelId,
  onClose,
  providerName = routerProviderName,
}: RouterModelDetailDrawerProps): ReactElement | null {
  const { t, locale } = useTranslation();
  const detail = useRouterModelDetail(modelId);
  const overrides = useRouterModelOverrides(modelId);

  if (modelId === null) {
    return null;
  }

  const model = detail.data;

  return (
    <div className="border-border bg-background fixed inset-y-0 end-0 z-40 w-full max-w-[480px] overflow-y-auto border-s shadow-xl">
      <div className="border-border flex items-center justify-between border-b px-4 py-3">
        <h2 className="text-lg font-semibold">
          {model?.displayName ?? t('codeLabels.registry.drawer.loading')}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          onClick={onClose}
          aria-label={t('codeLabels.registry.drawer.close')}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="space-y-4 p-4">
        <DrawerBody
          t={t}
          isLoading={detail.isLoading}
          isError={detail.isError}
          hasModel={model !== undefined}
        />
        {!detail.isLoading && !detail.isError && model !== undefined ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t('codeLabels.registry.drawer.identity')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row label={t('chat.provenanceProvider')} value={providerName(model.provider)} />
                <Row label={t('codeLabels.registry.drawer.modelKey')} value={model.modelKey} />
                <Row label={t('codeLabels.registry.drawer.family')} value={model.family ?? '—'} />
                <Row
                  label={t('codeLabels.registry.drawer.flags')}
                  value={
                    <span className="flex gap-1">
                      <Badge variant={model.isLocal ? 'default' : 'secondary'}>
                        {t(
                          model.isLocal
                            ? 'codeLabels.registry.drawer.local'
                            : 'codeLabels.registry.drawer.cloud',
                        )}
                      </Badge>
                      {model.isRouterOnly ? (
                        <Badge variant="outline">{t('routing.models.routerOnlyRouter')}</Badge>
                      ) : null}
                      <Badge
                        variant={
                          model.lifecycle === RouterModelLifecycle.ACTIVE ? 'default' : 'secondary'
                        }
                      >
                        {codeLabel(ROUTER_LIFECYCLE_LABEL_KEYS, model.lifecycle, t)}
                      </Badge>
                    </span>
                  }
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t('codeLabels.registry.drawer.economics')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row
                  label={t('codeLabels.registry.drawer.inputCost')}
                  value={model.inputCostPer1M !== null ? `$${model.inputCostPer1M}` : '—'}
                />
                <Row
                  label={t('codeLabels.registry.drawer.outputCost')}
                  value={model.outputCostPer1M !== null ? `$${model.outputCostPer1M}` : '—'}
                />
                <Row
                  label={t('codeLabels.registry.drawer.costConfidence')}
                  value={codeLabel(COST_CONFIDENCE_LABEL_KEYS, model.costConfidence, t)}
                />
                <Row
                  label={t('codeLabels.registry.drawer.costClass')}
                  value={
                    model.costClass !== null
                      ? codeLabel(MODEL_COST_CLASS_LABEL_KEYS, model.costClass, t)
                      : '—'
                  }
                />
                <Row
                  label={t('routing.models.columnQuality')}
                  value={codeLabel(QUALITY_TIER_LABEL_KEYS, model.qualityTier, t)}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t('codeLabels.registry.drawer.capabilities')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <Row
                  label={t('codeLabels.registry.drawer.contextWindow')}
                  value={
                    model.contextWindowTokens !== null
                      ? model.contextWindowTokens.toLocaleString(locale)
                      : '—'
                  }
                />
                <Row
                  label={t('modelScale.parametersLabel')}
                  value={
                    formatParameterCountDetail(
                      model.parameterCountBillions,
                      model.activeParameterCountBillions,
                      t,
                      locale,
                    ) ?? '—'
                  }
                />
                <Row
                  label={t('codeLabels.registry.drawer.modalitiesIn')}
                  value={
                    formatLocalList(
                      model.modalitiesIn.map((m) => codeLabel(MODALITY_LABEL_KEYS, m, t)),
                      locale,
                    ) || '—'
                  }
                />
                <Row
                  label={t('codeLabels.registry.drawer.modalitiesOut')}
                  value={
                    formatLocalList(
                      model.modalitiesOut.map((m) => codeLabel(MODALITY_LABEL_KEYS, m, t)),
                      locale,
                    ) || '—'
                  }
                />
                <Row
                  label={t('codeLabels.registry.drawer.domainTags')}
                  value={formatLocalList(
                    (model.domainTags.length > 0 ? model.domainTags : [DomainTag.GENERAL]).map(
                      (tag) => codeLabel(DOMAIN_TAG_LABEL_KEYS, tag, t),
                    ),
                    locale,
                  )}
                />
                <Row
                  label={t('routingPlayground.result.privacy')}
                  value={codeLabel(PRIVACY_CLASS_LABEL_KEYS, model.privacySupport, t)}
                />
                <Row
                  label={t('codeLabels.registry.drawer.latencyP95')}
                  value={
                    model.latencyP95Ms !== null
                      ? `${formatMilliseconds(model.latencyP95Ms, locale)} (${model.latencyClass !== null ? codeLabel(LATENCY_CLASS_LABEL_KEYS, model.latencyClass, t) : '—'})`
                      : '—'
                  }
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  {t('codeLabels.registry.drawer.overrides')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <OverridesPanel t={t} isLoading={overrides.isLoading} data={overrides.data} />
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </div>
  );
}

function DrawerBody({
  t,
  isLoading,
  isError,
  hasModel,
}: {
  t: TranslateFunction;
  isLoading: boolean;
  isError: boolean;
  hasModel: boolean;
}): ReactElement | null {
  if (isLoading) {
    return (
      <p className="text-muted-foreground text-sm">{t('codeLabels.registry.drawer.loading')}</p>
    );
  }
  if (isError || !hasModel) {
    return <p className="text-destructive text-sm">{t('codeLabels.registry.drawer.loadFailed')}</p>;
  }
  return null;
}

function OverridesPanel({
  t,
  isLoading,
  data,
}: {
  t: TranslateFunction;
  isLoading: boolean;
  data: RouterAdminOverride[] | undefined;
}): ReactElement {
  if (isLoading) {
    return (
      <p className="text-muted-foreground">{t('codeLabels.registry.drawer.loadingOverrides')}</p>
    );
  }
  if (data === undefined || data.length === 0) {
    return <p className="text-muted-foreground">{t('codeLabels.registry.drawer.noOverrides')}</p>;
  }
  return (
    <ul className="space-y-1">
      {data.map((o) => (
        <li
          key={o.id}
          className="border-border flex items-center justify-between rounded border px-2 py-1"
        >
          <span className="font-mono text-xs">{o.fieldName}</span>
          <span className="text-muted-foreground text-xs">
            {t('codeLabels.registry.drawer.setBy', { user: o.setBy })}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Row({ label, value }: RouterModelDetailRowProps): ReactElement {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-muted-foreground text-xs">{label}</span>
      <span className="text-end font-medium">{value}</span>
    </div>
  );
}
