'use client';

import { PasswordInput } from '@/components/common/password-input';
import { ResearchProviderTryPanel } from '@/components/research/research-provider-try-panel';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useResearchTemplateDialog } from '@/hooks/research/use-research-template-dialog';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderTemplateDialogProps } from '@/types/research-provider-template.types';

/** Simple mode on top (template, name, key); everything else is folded under "Advanced". */
export function ResearchTemplateDialog({
  open,
  onOpenChange,
  templates,
}: ResearchProviderTemplateDialogProps): React.ReactElement {
  const { t } = useTranslation();
  const ctrl = useResearchTemplateDialog(templates);
  const busy = ctrl.isSaving || ctrl.isTrying;
  const saved = ctrl.tryResult !== null || ctrl.isTrying;
  const close = (next: boolean): void => {
    if (busy) {
      return;
    }
    if (!next) {
      ctrl.reset();
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('researchProviderTemplates.dialogTitle')}</DialogTitle>
          <DialogDescription>{t('researchProviderTemplates.dialogDescription')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ctrl.submit();
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="rpt-template" className="text-sm font-medium">
              {t('researchProviderTemplates.template')}
            </label>
            <Select
              value={ctrl.form.templateId}
              onValueChange={ctrl.chooseTemplate}
              disabled={saved}
            >
              <SelectTrigger id="rpt-template">
                <SelectValue placeholder={t('researchProviderTemplates.templatePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {templates.map((template) => (
                  <SelectItem key={template.id} value={template.id}>
                    {template.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {ctrl.template?.description ? (
              <p className="text-muted-foreground text-xs">{ctrl.template.description}</p>
            ) : null}
          </div>
          {ctrl.template !== undefined && ctrl.template.engines.length > 0 ? (
            <div className="flex flex-col gap-1">
              <label htmlFor="rpt-engine" className="text-sm font-medium">
                {t('researchProviderTemplates.engine')}
              </label>
              <Select
                value={ctrl.form.engineId}
                onValueChange={(value) => ctrl.setField('engineId', value)}
                disabled={saved}
              >
                <SelectTrigger id="rpt-engine">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ctrl.template.engines.map((engine) => (
                    <SelectItem key={engine.id} value={engine.id}>
                      {engine.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <label htmlFor="rpt-name" className="text-sm font-medium">
              {t('researchProviderTemplates.name')}
            </label>
            <Input
              id="rpt-name"
              value={ctrl.form.name}
              disabled={saved}
              onChange={(event) => ctrl.setField('name', event.target.value)}
            />
          </div>
          {ctrl.template?.needsKey === false ? (
            <p className="text-muted-foreground text-xs">
              {t('researchProviderTemplates.noKeyNeeded')}
            </p>
          ) : (
            <div className="flex flex-col gap-1">
              <label htmlFor="rpt-key" className="text-sm font-medium">
                {t('researchProviderTemplates.apiKey')}
              </label>
              <PasswordInput
                id="rpt-key"
                autoComplete="off"
                value={ctrl.form.apiKey}
                disabled={saved}
                onChange={(event) => ctrl.setField('apiKey', event.target.value)}
              />
              <p className="text-muted-foreground text-xs">
                {t('researchProviderTemplates.apiKeyHint')}
              </p>
            </div>
          )}
          <details className="rounded border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              {t('researchProviderTemplates.advanced')}
            </summary>
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="rpt-base" className="text-sm font-medium">
                  {t('researchProviderTemplates.baseUrl')}
                </label>
                <Input
                  id="rpt-base"
                  dir="ltr"
                  placeholder={ctrl.template?.baseUrl ?? ''}
                  value={ctrl.form.baseUrl}
                  disabled={saved}
                  onChange={(event) => ctrl.setField('baseUrl', event.target.value)}
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="rpt-priority" className="text-sm font-medium">
                    {t('researchProviderTemplates.priority')}
                  </label>
                  <Input
                    id="rpt-priority"
                    inputMode="numeric"
                    dir="ltr"
                    placeholder={String(ctrl.template?.defaultPriority ?? '')}
                    value={ctrl.form.priority}
                    disabled={saved}
                    onChange={(event) => ctrl.setField('priority', event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="rpt-timeout" className="text-sm font-medium">
                    {t('researchProviderTemplates.timeoutMs')}
                  </label>
                  <Input
                    id="rpt-timeout"
                    inputMode="numeric"
                    dir="ltr"
                    placeholder={String(ctrl.template?.timeoutMs ?? '')}
                    value={ctrl.form.timeoutMs}
                    disabled={saved}
                    onChange={(event) => ctrl.setField('timeoutMs', event.target.value)}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="rpt-cost" className="text-sm font-medium">
                    {t('researchProviderTemplates.costPerCall')}
                  </label>
                  <Input
                    id="rpt-cost"
                    inputMode="numeric"
                    dir="ltr"
                    placeholder={String(ctrl.template?.costMicroUsdPerCall ?? '')}
                    value={ctrl.form.costMicroUsdPerCall}
                    disabled={saved}
                    onChange={(event) => ctrl.setField('costMicroUsdPerCall', event.target.value)}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="rpt-allow" className="text-sm font-medium">
                  {t('researchProviderTemplates.allowlist')}
                </label>
                <Input
                  id="rpt-allow"
                  dir="ltr"
                  value={ctrl.form.allowlistDomains}
                  disabled={saved}
                  onChange={(event) => ctrl.setField('allowlistDomains', event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="rpt-block" className="text-sm font-medium">
                  {t('researchProviderTemplates.blocklist')}
                </label>
                <Input
                  id="rpt-block"
                  dir="ltr"
                  value={ctrl.form.blocklistDomains}
                  disabled={saved}
                  onChange={(event) => ctrl.setField('blocklistDomains', event.target.value)}
                />
                <p className="text-muted-foreground text-xs">
                  {t('researchProviderTemplates.domainsHint')}
                </p>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="rpt-mapping" className="text-sm font-medium">
                  {t('researchProviderTemplates.mapping')}
                </label>
                <Textarea
                  id="rpt-mapping"
                  dir="ltr"
                  rows={5}
                  value={ctrl.form.mappingJson}
                  disabled={saved}
                  onChange={(event) => ctrl.setField('mappingJson', event.target.value)}
                />
                <p className="text-muted-foreground text-xs">
                  {t('researchProviderTemplates.mappingHint')}
                </p>
              </div>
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
          <ResearchProviderTryPanel result={ctrl.tryResult} isPending={ctrl.isTrying} />
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={busy}>
              {t('researchProviderTemplates.close')}
            </Button>
            {saved ? null : (
              <Button type="submit" disabled={!ctrl.canSubmit || busy}>
                {ctrl.isSaving
                  ? t('researchProviderTemplates.saving')
                  : t('researchProviderTemplates.save')}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
