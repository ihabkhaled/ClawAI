import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import type { WatchdogAiSettingsFormProps } from '@/types/watchdog-response.types';
import { watchdogAiMissingCapUsd } from '@/utilities/watchdog-ai-form.utility';

/** The switch, the model and the daily spend cap. Nothing is sent to a model until it is saved on. */
export function WatchdogAiSettingsForm({
  form,
  providers,
  onChange,
  onSave,
  isValid,
  isSaving,
  disabled,
  t,
}: WatchdogAiSettingsFormProps): ReactElement {
  const missingCap = watchdogAiMissingCapUsd(form);
  return (
    <form
      className="border-border bg-card flex flex-col gap-3 rounded-lg border p-3 text-sm"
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <span>{t('adminWatchdog.ai.provider')}</span>
          <Select
            value={form.provider}
            onValueChange={(provider) => onChange({ provider })}
            disabled={disabled}
          >
            <SelectTrigger aria-label={t('adminWatchdog.ai.provider')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {providers.map((provider) => (
                <SelectItem key={provider} value={provider}>
                  {provider}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <label className="flex flex-col gap-1">
          {t('adminWatchdog.ai.model')}
          <Input
            dir="ltr"
            value={form.model}
            onChange={(event) => onChange({ model: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('adminWatchdog.ai.dailyCap')}
          <Input
            type="number"
            inputMode="decimal"
            min="0.01"
            max="20"
            step="0.01"
            value={form.dailyCapUsd}
            onChange={(event) => onChange({ dailyCapUsd: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('adminWatchdog.ai.inputPrice')}
          <Input
            type="number"
            inputMode="decimal"
            min="0.01"
            max="200"
            step="0.01"
            value={form.inputUsdPerMillion}
            onChange={(event) => onChange({ inputUsdPerMillion: event.target.value })}
            disabled={disabled}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t('adminWatchdog.ai.outputPrice')}
          <Input
            type="number"
            inputMode="decimal"
            min="0.01"
            max="200"
            step="0.01"
            value={form.outputUsdPerMillion}
            onChange={(event) => onChange({ outputUsdPerMillion: event.target.value })}
            disabled={disabled}
          />
        </label>
      </div>
      {missingCap === null ? null : (
        <p role="alert" className="text-destructive font-medium">
          {t('adminWatchdog.ai.capTooSmall', { min: missingCap.toFixed(2) })}
        </p>
      )}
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
