import { PasswordInput } from '@/components/common/password-input';
import { Input } from '@/components/ui/input';
import { RESEARCH_PROVIDER_STORED_KEY_MASK } from '@/constants/research-provider-edit.constants';
import type { ResearchProviderEditFieldsProps } from '@/types/research-provider-edit.types';

/** Name, address and the write-only key. Reused by any provider form that has these three. */
export function ResearchProviderConnectionFields({
  form,
  onSetField,
  t,
  hasStoredKey,
  disabled,
}: ResearchProviderEditFieldsProps): React.ReactElement {
  return (
    <>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpe-name" className="text-sm font-medium">
          {t('research.providers.name')}
        </label>
        <Input
          id="rpe-name"
          value={form.name}
          disabled={disabled}
          onChange={(e) => onSetField('name', e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpe-base" className="text-sm font-medium">
          {t('research.providers.baseUrl')}
        </label>
        <Input
          id="rpe-base"
          dir="ltr"
          value={form.baseUrl}
          disabled={disabled}
          onChange={(e) => onSetField('baseUrl', e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="rpe-key" className="text-sm font-medium">
          {t('researchProviderEdit.apiKey')}
        </label>
        <PasswordInput
          id="rpe-key"
          autoComplete="off"
          value={form.apiKey}
          disabled={disabled}
          placeholder={hasStoredKey ? RESEARCH_PROVIDER_STORED_KEY_MASK : ''}
          onChange={(e) => onSetField('apiKey', e.target.value)}
        />
        <p className="text-muted-foreground text-xs" data-testid="rpe-key-hint">
          {hasStoredKey
            ? t('researchProviderEdit.apiKeyStoredHint')
            : t('researchProviderEdit.apiKeyNoneHint')}
        </p>
      </div>
    </>
  );
}
