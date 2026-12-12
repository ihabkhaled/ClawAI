import { History, Pencil, RotateCcw } from 'lucide-react';
import type { ReactElement } from 'react';

import { RegistrySettingBadges } from '@/components/admin/registry-settings/registry-setting-badges';
import { RegistrySettingFacts } from '@/components/admin/registry-settings/registry-setting-facts';
import { Button } from '@/components/ui/button';
import { RegistrySettingInputKind } from '@/enums/registry-setting.enum';
import type { RegistrySettingRowProps } from '@/types/registry-settings-ui.types';
import { registryInputKind } from '@/utilities/registry-settings.utility';

/** One setting: its key, description and facts, and the controls the viewer may use. */
export function RegistrySettingRow({
  setting,
  canManage,
  t,
  onEdit,
  onReset,
  onHistory,
}: RegistrySettingRowProps): ReactElement {
  const kind = registryInputKind(setting);
  const mayWrite = canManage && setting.canEdit && !setting.orphan;
  return (
    <li
      className="flex flex-col gap-2 py-4 first:pt-0 last:pb-0"
      data-testid={`registry-setting-${setting.key}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <code className="text-sm font-semibold break-all">{setting.key}</code>
        <RegistrySettingBadges setting={setting} t={t} />
      </div>
      <p className="text-muted-foreground text-sm">{setting.description}</p>
      <RegistrySettingFacts setting={setting} t={t} />
      {kind === RegistrySettingInputKind.Unsupported ? (
        <p className="text-muted-foreground text-xs" data-testid="registry-setting-unsupported">
          {t('registrySettings.unsupported')}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {mayWrite && kind !== RegistrySettingInputKind.Unsupported ? (
          <Button size="sm" variant="outline" onClick={() => onEdit(setting)}>
            <Pencil className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t('registrySettings.action.edit')}
          </Button>
        ) : null}
        {mayWrite && !setting.isDefault ? (
          <Button size="sm" variant="outline" onClick={() => onReset(setting)}>
            <RotateCcw className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
            {t('registrySettings.action.reset')}
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={() => onHistory(setting)}>
          <History className="me-1.5 h-3.5 w-3.5" aria-hidden="true" />
          {t('registrySettings.action.history')}
        </Button>
      </div>
    </li>
  );
}
