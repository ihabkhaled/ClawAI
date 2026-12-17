import { ModelPicker } from '@/components/chat/model-picker';
import { useDeepResearchModelChoice } from '@/hooks/research/use-deep-research-model-choice';
import type { DeepResearchModelFieldProps } from '@/types/deep-research-jobs.types';

/** The model that writes the report: the chat's own dropdown, "my default model" first. */
export function DeepResearchModelField({
  t,
  model,
  onPick,
}: DeepResearchModelFieldProps): React.ReactElement {
  const choice = useDeepResearchModelChoice(model, onPick);
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor="deep-report-model" className="text-sm font-medium">
        {t('deepResearchJobs.form.model')}
      </label>
      <ModelPicker
        id="deep-report-model"
        ariaLabel={t('deepResearchJobs.form.model')}
        groups={choice.groups}
        value={choice.value}
        onChange={choice.onChange}
        isLoading={choice.isLoading}
        autoOption={{ value: choice.autoValue, label: t('deepResearchJobs.form.modelDefault') }}
        placeholder={t('deepResearchJobs.form.modelDefault')}
        loadingPlaceholder={t('chat.modelSelector.loading')}
        emptyPlaceholder={t('chat.modelSelector.empty')}
        searchPlaceholder={t('chat.modelSelector.search')}
        noResultsLabel={t('chat.modelSelector.noResults')}
        triggerClassName="h-10 w-full text-sm"
      />
      <p className="text-muted-foreground text-xs">{t('deepResearchJobs.form.modelHint')}</p>
    </div>
  );
}
