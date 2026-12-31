import type { ReactElement } from 'react';

import { LoadingSpinner } from '@/components/common/loading-spinner';
import { Badge } from '@/components/ui/badge';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { REGISTRY_SETTING_ACTION_KEYS } from '@/constants/registry-settings.constants';
import { BadgeVariant } from '@/enums/badge-variant.enum';
import { useRegistrySettingHistory } from '@/hooks/admin/use-registry-setting-history';
import type { RegistrySettingHistorySheetProps } from '@/types/registry-settings-ui.types';
import { formatRegistryTimestamp } from '@/utilities/registry-settings-display.utility';

/** Who changed one key, when, from what to what, and why. */
export function RegistrySettingHistorySheet({
  scope,
  setting,
  onClose,
}: RegistrySettingHistorySheetProps): ReactElement {
  const { t, locale, entries, isLoading, isError } = useRegistrySettingHistory(scope, setting.key);
  let body: ReactElement;
  if (isLoading) {
    body = <LoadingSpinner label={t('registrySettings.history.loading')} />;
  } else if (isError) {
    body = <p className="text-destructive text-sm">{t('registrySettings.history.failed')}</p>;
  } else if (entries.length === 0) {
    body = <p className="text-muted-foreground text-sm">{t('registrySettings.history.empty')}</p>;
  } else {
    body = (
      <ol className="flex flex-col gap-3" data-testid="registry-history-list">
        {entries.map((entry) => (
          <li
            key={`${entry.version}-${entry.createdAt}`}
            className="border-border rounded-md border p-3 text-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={BadgeVariant.OUTLINE}>
                {t(REGISTRY_SETTING_ACTION_KEYS[entry.action])}
              </Badge>
              <span className="text-muted-foreground text-xs">
                {formatRegistryTimestamp(entry.createdAt, locale)}
              </span>
            </div>
            <p className="mt-2 break-all">
              {entry.redacted === true
                ? t('registrySettings.fact.hidden')
                : t('registrySettings.history.change', {
                    from: entry.oldValue ?? t('registrySettings.history.none'),
                    to: entry.newValue ?? t('registrySettings.history.none'),
                  })}
            </p>
            <p className="text-muted-foreground mt-1 text-xs">
              {t('registrySettings.history.by', { actor: entry.actor, version: entry.version })}
            </p>
            {entry.reason === '' ? null : <p className="mt-1 text-xs">{entry.reason}</p>}
          </li>
        ))}
      </ol>
    );
  }
  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : onClose())}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{t('registrySettings.history.title')}</SheetTitle>
          <SheetDescription className="break-all">{setting.key}</SheetDescription>
        </SheetHeader>
        <div className="mt-4">{body}</div>
      </SheetContent>
    </Sheet>
  );
}
