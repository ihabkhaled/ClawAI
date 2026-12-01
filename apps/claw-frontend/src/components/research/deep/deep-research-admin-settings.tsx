import { ResearchNumberField } from '@/components/research/governance/research-number-field';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { DEEP_RESEARCH_SETTING_LABEL_KEYS } from '@/constants/deep-research.constants';
import { DeepResearchSettingField } from '@/enums/deep-research.enum';
import type { DeepResearchAdminSettingsProps } from '@/types/deep-research.types';

/** The switch and the platform-wide bounds of background research. */
export function DeepResearchAdminSettings({
  controller,
  draft,
}: DeepResearchAdminSettingsProps): React.ReactElement {
  const { t } = controller;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t('deepResearch.admin.enabled')}</p>
          <p className="text-muted-foreground text-xs">{t('deepResearch.admin.enabledHint')}</p>
        </div>
        {/* The shared Switch passes on `aria-label` only: no test id, no labelledby. */}
        <Switch
          aria-label={t('deepResearch.admin.enabled')}
          checked={draft.enabled}
          onCheckedChange={(enabled) => controller.changeSettings({ enabled })}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Object.values(DeepResearchSettingField).map((field) => (
          <ResearchNumberField
            key={field}
            id={`deep-setting-${field}`}
            label={t(DEEP_RESEARCH_SETTING_LABEL_KEYS[field])}
            value={draft[field]}
            min={0}
            onChange={(value) => controller.changeSettings({ [field]: value })}
          />
        ))}
        <ResearchNumberField
          id="deep-setting-budget"
          label={t('deepResearch.admin.budget')}
          value={draft.budgetUsd}
          step="0.01"
          min={0}
          onChange={(budgetUsd) => controller.changeSettings({ budgetUsd })}
        />
      </div>
      <p className="text-muted-foreground text-xs">{t('deepResearch.admin.budgetHint')}</p>
      <Button
        className="self-start"
        data-testid="deep-settings-save"
        disabled={controller.isSaving}
        onClick={controller.saveSettings}
      >
        {t('common.save')}
      </Button>
    </div>
  );
}
