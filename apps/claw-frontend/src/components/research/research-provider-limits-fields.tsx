import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import type { ResearchProviderEditFieldsProps } from '@/types/research-provider-edit.types';

/** On/off, priority, timeout and the two domain lists. */
export function ResearchProviderLimitsFields({
  form,
  onSetField,
  t,
  disabled,
}: ResearchProviderEditFieldsProps): React.ReactElement {
  return (
    <>
      <div className="flex items-center justify-between gap-3">
        <label htmlFor="rpe-enabled" className="text-sm font-medium">
          {t('researchProviderEdit.enabled')}
        </label>
        <Switch
          id="rpe-enabled"
          checked={form.enabled}
          disabled={disabled}
          onCheckedChange={(checked) => onSetField('enabled', checked)}
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="rpe-priority" className="text-sm font-medium">
            {t('researchProviderEdit.priority')}
          </label>
          <Input
            id="rpe-priority"
            inputMode="numeric"
            value={form.priority}
            disabled={disabled}
            aria-describedby="rpe-priority-hint"
            onChange={(e) => onSetField('priority', e.target.value)}
          />
          <p id="rpe-priority-hint" className="text-muted-foreground text-xs">
            {t('researchProviderEdit.priorityHint')}
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="rpe-timeout" className="text-sm font-medium">
            {t('researchProviderEdit.timeout')}
          </label>
          <Input
            id="rpe-timeout"
            inputMode="numeric"
            value={form.timeoutMs}
            disabled={disabled}
            onChange={(e) => onSetField('timeoutMs', e.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpe-allow" className="text-sm font-medium">
          {t('researchProviderEdit.allowlist')}
        </label>
        <Textarea
          id="rpe-allow"
          dir="ltr"
          rows={3}
          value={form.allowlistDomains}
          disabled={disabled}
          onChange={(e) => onSetField('allowlistDomains', e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpe-block" className="text-sm font-medium">
          {t('researchProviderEdit.blocklist')}
        </label>
        <Textarea
          id="rpe-block"
          dir="ltr"
          rows={3}
          value={form.blocklistDomains}
          disabled={disabled}
          onChange={(e) => onSetField('blocklistDomains', e.target.value)}
        />
        <p className="text-muted-foreground text-xs">{t('researchProviderEdit.domainsHint')}</p>
      </div>
    </>
  );
}
