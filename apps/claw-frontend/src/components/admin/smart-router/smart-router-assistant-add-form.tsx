import { ModelPicker } from '@/components/chat/model-picker';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAssistantModelAddForm } from '@/hooks/admin/use-assistant-model-add-form';
import type { SmartRouterAssistantAddFormProps } from '@/types/smart-router-admin.types';

/** Adds one candidate to the end of a role's list, using the chat model picker
 * narrowed to the models this role can run. */
export function SmartRouterAssistantAddForm({
  role,
  onAdd,
  isPending,
  t,
}: SmartRouterAssistantAddFormProps): React.ReactElement {
  const { modelGroups, modelValue, selectModel, isLoadingModels, buildInput, reset } =
    useAssistantModelAddForm(role);
  const fieldId = `assistant-model-${role}`;

  const handleSubmit = (event: React.FormEvent): void => {
    event.preventDefault();
    const input = buildInput();
    if (input === null) {
      return;
    }
    onAdd(input);
    reset();
  };

  return (
    <Card>
      <CardContent className="p-4">
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4">
          <p className="text-sm font-medium">{t('smartRouterAdmin.assistant.addCandidateTitle')}</p>
          <div className="grid grid-cols-1 gap-2 sm:max-w-md">
            <label htmlFor={fieldId} className="text-sm font-medium">
              {t('smartRouterAdmin.entryForm.modelAlias')}
            </label>
            <ModelPicker
              id={fieldId}
              groups={modelGroups}
              value={modelValue}
              onChange={selectModel}
              isLoading={isLoadingModels}
              ariaLabel={t('smartRouterAdmin.entryForm.modelAlias')}
              placeholder={t('smartRouterAdmin.entryForm.modelAliasPlaceholder')}
              loadingPlaceholder={t('chat.modelSelector.loading')}
              emptyPlaceholder={t('chat.modelSelector.empty')}
              searchPlaceholder={t('chat.modelSelector.search')}
              noResultsLabel={t('chat.modelSelector.noResults')}
              triggerClassName="touch:min-h-11"
            />
          </div>
          <div>
            <Button type="submit" disabled={isPending || modelValue === null}>
              {t('smartRouterAdmin.assistant.addCandidateSubmit')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
