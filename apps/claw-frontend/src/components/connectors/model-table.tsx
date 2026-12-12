import { DataTable } from '@/components/common/data-table';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { providerDisplayName } from '@/constants';
import { MODEL_LIFECYCLE_LABEL_KEYS } from '@/constants/ui-text-label.constants';
import { useModelScaleFormatter } from '@/hooks/chat/use-model-scale-formatter';
import { useTranslation } from '@/lib/i18n';
import type { ConnectorModel, DataTableColumn, ModelTableProps } from '@/types';
import { formatContextTokens, getLifecycleBadgeVariant } from '@/utilities';
import { codeLabel } from '@/utilities/code-label.utility';

export function ModelTable({
  models,
  showProvider = false,
  emptyMessage,
  compareSelection,
  onToggleCompare,
}: ModelTableProps) {
  const { t } = useTranslation();
  const { parameterLabel, parametersHeading } = useModelScaleFormatter();
  const isCompareMode = compareSelection !== undefined && onToggleCompare !== undefined;
  const columns: DataTableColumn<ConnectorModel>[] = [];

  if (isCompareMode) {
    columns.push({
      key: 'select',
      header: '',
      className: 'w-10',
      render: (model) => (
        <Checkbox
          checked={compareSelection.has(model.id)}
          onCheckedChange={() => onToggleCompare(model.id)}
          aria-label={model.displayName}
        />
      ),
    });
  }

  columns.push({
    key: 'displayName',
    header: t('models.colModel'),
    render: (model) => (
      <div>
        <span className="font-medium">{model.displayName}</span>
        <p className="text-muted-foreground text-xs">{model.modelKey}</p>
      </div>
    ),
  });

  if (showProvider) {
    columns.push({
      key: 'provider',
      header: t('connectors.provider'),
      render: (model) => (
        <span className="text-sm">
          {model.providerDisplayName ?? providerDisplayName(model.provider)}
        </span>
      ),
    });
  }

  columns.push(
    {
      key: 'lifecycle',
      header: t('models.lifecycle'),
      render: (model) => (
        <Badge variant={getLifecycleBadgeVariant(model.lifecycle)}>
          {codeLabel(MODEL_LIFECYCLE_LABEL_KEYS, model.lifecycle, t)}
        </Badge>
      ),
    },
    {
      key: 'capabilities',
      header: t('models.capabilities.label'),
      render: (model) => (
        <div className="flex flex-wrap gap-1">
          {model.supportsStreaming ? (
            <Badge variant="outline" className="text-xs">
              {t('models.streaming')}
            </Badge>
          ) : null}
          {model.supportsTools ? (
            <Badge variant="outline" className="text-xs">
              {t('models.tools')}
            </Badge>
          ) : null}
          {model.supportsVision ? (
            <Badge variant="outline" className="text-xs">
              {t('models.vision')}
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      key: 'context',
      header: t('models.context'),
      className: 'text-end',
      render: (model) => (
        <span className="text-muted-foreground text-sm">
          {formatContextTokens(model.maxContextTokens)}
        </span>
      ),
    },
    {
      key: 'parameters',
      header: parametersHeading,
      className: 'text-end',
      render: (model) => (
        <span className="text-muted-foreground text-sm">
          {parameterLabel(model.provider, model.modelKey) ?? '-'}
        </span>
      ),
    },
  );

  return (
    <DataTable
      columns={columns}
      data={models}
      keyExtractor={(model) => model.id}
      emptyMessage={emptyMessage ?? t('models.noSyncedModels')}
      mobileTitleKey="displayName"
    />
  );
}
