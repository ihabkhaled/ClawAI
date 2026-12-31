import { ResearchNumberField } from '@/components/research/governance/research-number-field';
import { Button } from '@/components/ui/button';
import {
  DEEP_RESEARCH_AVAILABILITY_CHOICES,
  DEEP_RESEARCH_SETTING_BOUNDS,
  DEEP_RESEARCH_SETTING_LABEL_KEYS,
} from '@/constants/deep-research.constants';
import { DeepResearchSettingField } from '@/enums/deep-research.enum';
import type { DeepResearchAdminSettingsProps } from '@/types/deep-research.types';
import { outOfRangeMessage } from '@/utilities/deep-research-bounds.utility';

/** The three-state switch and the platform-wide bounds of background research. */
export function DeepResearchAdminSettings({
  controller,
  draft,
}: DeepResearchAdminSettingsProps): React.ReactElement {
  const { t } = controller;
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2" data-testid="deep-availability">
        <legend className="text-sm font-medium">{t('deepResearchHub.availability.title')}</legend>
        {DEEP_RESEARCH_AVAILABILITY_CHOICES.map((choice) => (
          <label
            key={choice.value}
            htmlFor={`deep-availability-${choice.value}`}
            aria-label={t(choice.labelKey)}
            className="has-[:checked]:border-primary flex cursor-pointer items-start gap-3 rounded border p-3"
          >
            <input
              id={`deep-availability-${choice.value}`}
              type="radio"
              name="deep-availability"
              className="mt-1 size-4 shrink-0"
              value={choice.value}
              checked={draft.availability === choice.value}
              data-testid={`deep-availability-${choice.value}`}
              onChange={() => controller.changeSettings({ availability: choice.value })}
            />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{t(choice.labelKey)}</span>
              <span className="text-muted-foreground block text-xs">{t(choice.hintKey)}</span>
            </span>
          </label>
        ))}
        <p className="text-muted-foreground text-xs">
          {t('deepResearchHub.availability.lowerHint')}
        </p>
      </fieldset>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Object.values(DeepResearchSettingField).map((field) => (
          <ResearchNumberField
            key={field}
            id={`deep-setting-${field}`}
            label={t(DEEP_RESEARCH_SETTING_LABEL_KEYS[field])}
            value={draft[field]}
            min={DEEP_RESEARCH_SETTING_BOUNDS[field][0]}
            max={DEEP_RESEARCH_SETTING_BOUNDS[field][1]}
            error={outOfRangeMessage(draft[field], DEEP_RESEARCH_SETTING_BOUNDS[field], t)}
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
