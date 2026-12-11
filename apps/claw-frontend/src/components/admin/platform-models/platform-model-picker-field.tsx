import { ModelPicker } from '@/components/chat/model-picker';
import type { PlatformModelPickerFieldProps } from '@/types/platform-model.types';

/** One saved platform model in the chat model picker, saying so when it is no longer offered. */
export function PlatformModelPickerField({
  id,
  groups,
  row,
  isLoading,
  ariaLabel,
  disabled,
  onChange,
  t,
}: PlatformModelPickerFieldProps): React.ReactElement {
  return (
    <div className="min-w-0 flex-1">
      <ModelPicker
        id={id}
        groups={groups}
        value={row.value}
        onChange={onChange}
        isLoading={isLoading}
        disabled={disabled}
        ariaLabel={ariaLabel}
        placeholder={t('platformModels.placeholder')}
        loadingPlaceholder={t('chat.modelSelector.loading')}
        emptyPlaceholder={t('chat.modelSelector.empty')}
        searchPlaceholder={t('chat.modelSelector.search')}
        noResultsLabel={t('chat.modelSelector.noResults')}
        triggerClassName="touch:min-h-11"
      />
      {row.isUnavailable ? (
        <p className="text-destructive mt-1 text-xs" data-testid={`${id}-unavailable`}>
          {t('platformModels.unavailableNote')}
        </p>
      ) : null}
    </div>
  );
}
