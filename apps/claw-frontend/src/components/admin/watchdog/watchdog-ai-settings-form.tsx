import type { ReactElement } from 'react';

import { PlatformModelPickerField } from '@/components/admin/platform-models/platform-model-picker-field';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { WatchdogAiSettingsFormProps } from '@/types/watchdog-response.types';
import { decodeModelValue } from '@/utilities/model-selector.utility';

/**
 * The switch and the model. The model is CHOSEN from the chat model list (rules/71), so provider and
 * model come from one choice. Nothing is sent to a model until it is saved on.
 */
export function WatchdogAiSettingsForm({
  form,
  modelPicker,
  onChange,
  onSave,
  isValid,
  isSaving,
  disabled,
  t,
}: WatchdogAiSettingsFormProps): ReactElement {
  return (
    <form
      className="border-border bg-card flex min-w-0 flex-col gap-3 rounded-lg border p-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <span id="watchdog-ai-label" className="font-medium">
          {t('adminWatchdog.ai.switchLabel')}
        </span>
        <Switch
          checked={form.enabled}
          onCheckedChange={(enabled) => onChange({ enabled })}
          disabled={disabled}
          aria-labelledby="watchdog-ai-label"
        />
      </div>
      <div className="flex w-full min-w-0 flex-col gap-1 sm:max-w-sm">
        <span>{t('adminWatchdog.ai.model')}</span>
        <PlatformModelPickerField
          id="watchdog-ai-model"
          groups={modelPicker.groups}
          row={modelPicker.row}
          isLoading={modelPicker.isLoading}
          ariaLabel={t('adminWatchdog.ai.model')}
          disabled={disabled}
          onChange={(value) => {
            const picked = value === null ? null : decodeModelValue(value);
            if (picked !== null) {
              onChange(picked);
            }
          }}
          t={t}
        />
        {!modelPicker.isLoading && !modelPicker.isKnown ? (
          <p role="alert" className="text-destructive text-xs">
            {t('platformModels.catalogUnknown')}
          </p>
        ) : null}
      </div>
      <Button
        type="submit"
        className="touch:min-h-11 self-start"
        disabled={disabled || !isValid || isSaving}
      >
        {t('adminWatchdog.ai.save')}
      </Button>
    </form>
  );
}
