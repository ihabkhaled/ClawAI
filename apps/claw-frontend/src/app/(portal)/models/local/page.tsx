'use client';

import { Download, HardDrive, Activity } from 'lucide-react';

import { DataTable } from '@/components/common/data-table';
import { EmptyState } from '@/components/common/empty-state';
import { LoadingSpinner } from '@/components/common/loading-spinner';
import { PageHeader } from '@/components/common/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { RUNTIME_TYPE_LABELS, MODEL_ROLES } from '@/constants';
import {
  HEALTH_STATUS_LABEL_KEYS,
  MODEL_ROLE_LABEL_KEYS,
} from '@/constants/ui-text-label.constants';
import { useLocalModelsPage } from '@/hooks/ollama/use-local-models-page';
import { useTranslation } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { DataTableColumn, LocalModel } from '@/types';
import { formatBytes, getHealthStatusColor } from '@/utilities';
import { codeLabel } from '@/utilities/code-label.utility';
import { formatMilliseconds } from '@/utilities/format-duration.utility';

export default function LocalModelsPage(): React.ReactElement {
  const {
    models,
    isLoading,
    isError,
    error,
    runtimes,
    isRuntimesLoading,
    healthStatus,
    healthRuntime,
    healthLatency,
    pullModelName,
    setPullModelName,
    pullRuntime,
    setPullRuntime,
    handlePullModel,
    isPullPending,
    pullFieldErrors,
    clearPullFieldErrors,
    handleAssignRole,
    isAssignPending,
  } = useLocalModelsPage();

  const { t, locale } = useTranslation();

  const columns: DataTableColumn<LocalModel>[] = [
    {
      key: 'name',
      header: t('models.colModel'),
      render: (row) => (
        <div className="flex flex-col">
          <span className="font-medium">{row.name}</span>
          <span className="text-muted-foreground text-xs">{row.tag}</span>
        </div>
      ),
    },
    {
      key: 'runtime',
      header: t('models.colRuntime'),
      render: (row) => (
        <Badge variant="outline">{RUNTIME_TYPE_LABELS[row.runtime] ?? row.runtime}</Badge>
      ),
    },
    {
      key: 'size',
      header: t('models.colSize'),
      render: (row) => <span className="tabular-nums">{formatBytes(row.sizeBytes)}</span>,
    },
    {
      key: 'family',
      header: t('models.colFamily'),
      render: (row) => (
        <span className="text-muted-foreground">{row.family ?? t('common.notAvailable')}</span>
      ),
    },
    {
      key: 'parameters',
      header: t('models.colParameters'),
      render: (row) => (
        <span className="text-muted-foreground tabular-nums">
          {row.parameters ?? t('common.notAvailable')}
        </span>
      ),
    },
    {
      key: 'roles',
      header: t('models.colRoles'),
      render: (row) => (
        <div className="flex flex-wrap gap-1">
          {row.roles
            .filter((r) => r.isActive)
            .map((r) => (
              <Badge key={r.role} variant="secondary" className="text-xs">
                {codeLabel(MODEL_ROLE_LABEL_KEYS, r.role, t)}
              </Badge>
            ))}
          {row.roles.filter((r) => r.isActive).length === 0 ? (
            <span className="text-muted-foreground text-xs">{t('models.noneRole')}</span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-end',
      render: (row) => (
        <Select onValueChange={(role) => handleAssignRole(row.id, role)} disabled={isAssignPending}>
          <SelectTrigger className="w-[140px]">
            <SelectValue placeholder={t('models.assignRole')} />
          </SelectTrigger>
          <SelectContent>
            {MODEL_ROLES.map((role) => (
              <SelectItem key={role} value={role}>
                {codeLabel(MODEL_ROLE_LABEL_KEYS, role, t)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ),
    },
  ];

  if (isError) {
    return (
      <div>
        <PageHeader title={t('models.localTitle')} description={t('models.localDescription')} />
        <div className="flex items-center justify-center py-12">
          <p className="text-destructive text-sm">
            {error?.message ?? t('models.localLoadFailed')}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div>
      <PageHeader title={t('models.localTitle')} description={t('models.localDescription')} />

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Activity className="h-5 w-5" />
              {t('models.runtimeHealth')}
            </CardTitle>
            <CardDescription>{t('models.runtimeHealthDesc')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-3">
              <div className={cn('h-3 w-3 rounded-full', getHealthStatusColor(healthStatus))} />
              <div className="flex flex-col">
                <span className="text-sm font-medium">
                  {healthStatus === null
                    ? t('common.unknown')
                    : codeLabel(HEALTH_STATUS_LABEL_KEYS, healthStatus, t)}
                </span>
                {healthRuntime ? (
                  <span className="text-muted-foreground text-xs">
                    {RUNTIME_TYPE_LABELS[healthRuntime] ?? healthRuntime}
                    {healthLatency !== null
                      ? ` - ${formatMilliseconds(healthLatency, locale)}`
                      : ''}
                  </span>
                ) : null}
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Download className="h-5 w-5" />
              {t('models.pullModel')}
            </CardTitle>
            <CardDescription>{t('models.pullModelDesc')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-2">
                <label htmlFor="pull-model-name" className="text-sm font-medium">
                  {t('models.modelName')}
                </label>
                <Input
                  id="pull-model-name"
                  value={pullModelName}
                  onChange={(e) => {
                    setPullModelName(e.target.value);
                    clearPullFieldErrors();
                  }}
                  placeholder={t('models.modelNamePlaceholder')}
                />
                {pullFieldErrors.modelName && (
                  <p className="text-destructive mt-1 text-sm">{pullFieldErrors.modelName[0]}</p>
                )}
              </div>
              <div className="w-full space-y-2 sm:w-[160px]">
                <label htmlFor="pull-model-runtime" className="text-sm font-medium">
                  {t('models.runtime')}
                </label>
                <Select
                  value={pullRuntime}
                  onValueChange={(value) => {
                    setPullRuntime(value);
                    clearPullFieldErrors();
                  }}
                >
                  <SelectTrigger id="pull-model-runtime">
                    <SelectValue placeholder={t('common.select')} />
                  </SelectTrigger>
                  <SelectContent>
                    {isRuntimesLoading ? (
                      <SelectItem value="__loading__" disabled>
                        {t('common.loading')}
                      </SelectItem>
                    ) : (
                      runtimes.map((rt) => (
                        <SelectItem key={rt} value={rt}>
                          {RUNTIME_TYPE_LABELS[rt] ?? rt}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
                {pullFieldErrors.runtime && (
                  <p className="text-destructive mt-1 text-sm">{pullFieldErrors.runtime[0]}</p>
                )}
              </div>
              <Button onClick={handlePullModel} disabled={isPullPending}>
                {isPullPending ? t('models.pulling') : t('models.pull')}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6">
        <h2 className="mb-4 text-lg font-semibold">{t('models.installedModels')}</h2>
        {isLoading && <LoadingSpinner label={t('models.loadingLocalModels')} />}

        {!isLoading && models.length === 0 && (
          <EmptyState
            icon={HardDrive}
            title={t('models.noLocalModels')}
            description={t('models.noLocalModelsDesc')}
          />
        )}

        {!isLoading && models.length > 0 && (
          <DataTable
            columns={columns}
            data={models}
            keyExtractor={(row) => row.id}
            emptyMessage={t('models.noLocalModels')}
            mobileTitleKey="name"
          />
        )}
      </div>
    </div>
  );
}
