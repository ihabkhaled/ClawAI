'use client';

import { ResearchTemplateTextField } from '@/components/research/research-template-text-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { useResearchTemplateEdit } from '@/hooks/research/use-research-template-edit';
import { useTranslation } from '@/lib/i18n';
import type { ResearchTemplateEditDialogProps } from '@/types/research-provider-template.types';

/** One template: name, description, address, timeout, priority, price; the config is folded under Advanced. */
export function ResearchTemplateEditDialog({
  templateId,
  onClose,
}: ResearchTemplateEditDialogProps): React.ReactElement {
  const { t } = useTranslation();
  const ctrl = useResearchTemplateEdit(templateId);
  const locked = ctrl.isSaving || ctrl.isLoading || ctrl.loadFailed;
  return (
    <Dialog
      open={templateId !== ''}
      onOpenChange={(next) => (next || ctrl.isSaving ? undefined : onClose())}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('researchProviderTemplates.templateEditTitle')}</DialogTitle>
          <DialogDescription>
            {t('researchProviderTemplates.templateEditDescription')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ctrl.submit().then((saved) => (saved ? onClose() : undefined));
          }}
        >
          <ResearchTemplateTextField
            id="rte-label"
            label={t('researchProviderTemplates.name')}
            value={ctrl.form.label}
            disabled={locked}
            onChange={(value) => ctrl.setField('label', value)}
          />
          <ResearchTemplateTextField
            id="rte-description"
            label={t('researchProviderTemplates.description')}
            value={ctrl.form.description}
            disabled={locked}
            onChange={(value) => ctrl.setField('description', value)}
          />
          <ResearchTemplateTextField
            id="rte-base"
            label={t('researchProviderTemplates.baseUrl')}
            value={ctrl.form.baseUrl}
            disabled={locked}
            ltr
            onChange={(value) => ctrl.setField('baseUrl', value)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <ResearchTemplateTextField
              id="rte-timeout"
              label={t('researchProviderTemplates.timeoutMs')}
              value={ctrl.form.timeoutMs}
              disabled={locked}
              ltr
              onChange={(value) => ctrl.setField('timeoutMs', value)}
            />
            <ResearchTemplateTextField
              id="rte-priority"
              label={t('researchProviderTemplates.priority')}
              value={ctrl.form.defaultPriority}
              disabled={locked}
              ltr
              onChange={(value) => ctrl.setField('defaultPriority', value)}
            />
            <ResearchTemplateTextField
              id="rte-cost"
              label={t('researchProviderTemplates.costPerCall')}
              value={ctrl.form.costMicroUsdPerCall}
              disabled={locked}
              ltr
              onChange={(value) => ctrl.setField('costMicroUsdPerCall', value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="rte-deep"
              checked={ctrl.form.deepResearchOnly}
              disabled={locked}
              onCheckedChange={(checked) => ctrl.setField('deepResearchOnly', checked === true)}
            />
            <label htmlFor="rte-deep" className="text-sm">
              {t('researchProviderTemplates.scopeDeep')}
            </label>
          </div>
          <details className="rounded border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              {t('researchProviderTemplates.advanced')}
            </summary>
            <div className="mt-3 flex flex-col gap-1">
              <label htmlFor="rte-config" className="text-sm font-medium">
                {t('researchProviderTemplates.templateConfig')}
              </label>
              <Textarea
                id="rte-config"
                dir="ltr"
                rows={10}
                value={ctrl.form.configJson}
                disabled={locked}
                onChange={(event) => ctrl.setField('configJson', event.target.value)}
              />
              <p className="text-muted-foreground text-xs">
                {t('researchProviderTemplates.templateConfigHint')}
              </p>
            </div>
          </details>
          {ctrl.errorKey !== null ? (
            <p
              role="alert"
              className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-2 text-xs"
            >
              {t(ctrl.errorKey)}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose} disabled={ctrl.isSaving}>
              {t('researchProviderTemplates.close')}
            </Button>
            <Button type="submit" disabled={locked}>
              {ctrl.isSaving
                ? t('researchProviderTemplates.saving')
                : t('researchProviderTemplates.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
