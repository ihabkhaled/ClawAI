import type { ReactElement } from 'react';

import { ModelPicker } from '@/components/chat/model-picker';
import { useRegistryModelField } from '@/hooks/admin/use-registry-model-field';
import type { RegistrySettingModelFieldProps } from '@/types/registry-settings-ui.types';

/** A model-valued setting: the chat model dropdown, never a text box (rule 71). The server checks the choice again. */
export function RegistrySettingModelField({
  id,
  value,
  onChange,
  disabled,
}: RegistrySettingModelFieldProps): ReactElement {
  const field = useRegistryModelField(value, onChange);
  const { t } = field;
  return (
    <ModelPicker
      id={id}
      groups={field.groups}
      value={field.value}
      onChange={field.onChange}
      isLoading={field.isLoading}
      disabled={disabled}
      ariaLabel={t('registrySettings.form.model')}
      placeholder={t('platformModels.placeholder')}
      loadingPlaceholder={t('chat.modelSelector.loading')}
      emptyPlaceholder={t('chat.modelSelector.empty')}
      searchPlaceholder={t('chat.modelSelector.search')}
      noResultsLabel={t('chat.modelSelector.noResults')}
      triggerClassName="touch:min-h-11"
    />
  );
}
