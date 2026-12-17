'use client';

import { Switch } from '@/components/ui/switch';
import { useResearchProviderEnableToggle } from '@/hooks/research/use-research-provider-enable-toggle';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderEnableSwitchProps } from '@/types/research-provider-template.types';

/** The on/off switch of one row: one click saves. A row with no key cannot be switched on, and says why. */
export function ResearchProviderEnableSwitch({
  provider,
  canWrite,
}: ResearchProviderEnableSwitchProps): React.ReactElement {
  const { t } = useTranslation();
  const ctrl = useResearchProviderEnableToggle(provider.id);
  const blocked = !provider.enabled && provider.needsKey === true;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Switch
          checked={provider.enabled}
          disabled={!canWrite || ctrl.isPending || blocked}
          aria-label={t(
            provider.enabled
              ? 'researchProviderTemplates.switchOff'
              : 'researchProviderTemplates.switchOn',
            { name: provider.name },
          )}
          onCheckedChange={(checked) => void ctrl.toggle(checked)}
        />
        <span className="text-xs">
          {t(
            provider.enabled
              ? 'researchProviderTemplates.stateOn'
              : 'researchProviderTemplates.stateOff',
          )}
        </span>
      </div>
      {ctrl.errorKey !== null ? (
        <p role="alert" className="text-destructive text-xs">
          {t(ctrl.errorKey)}
        </p>
      ) : null}
    </div>
  );
}
