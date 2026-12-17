'use client';

import { Pencil } from 'lucide-react';

import { ResearchTemplateEditDialog } from '@/components/research/research-template-edit-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { useResearchTemplatesDialog } from '@/hooks/research/use-research-templates-dialog';
import { useTranslation } from '@/lib/i18n';
import type { ResearchTemplatesDialogProps } from '@/types/research-provider-template.types';
import { researchVendorName } from '@/utilities/research-provider-admin.utility';

/** The vendor templates an admin may edit or switch off. A template that is off is not offered when adding a provider. */
export function ResearchTemplatesDialog({
  open,
  onOpenChange,
  templates,
}: ResearchTemplatesDialogProps): React.ReactElement {
  const { t } = useTranslation();
  const ctrl = useResearchTemplatesDialog();
  return (
    <>
      <Dialog open={open && ctrl.editingId === ''} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{t('researchProviderTemplates.templatesTitle')}</DialogTitle>
            <DialogDescription>
              {t('researchProviderTemplates.templatesDescription')}
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col divide-y">
            {templates.map((template) => {
              const on = template.enabled !== false;
              return (
                <li key={template.id} className="flex flex-wrap items-center gap-3 py-2">
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{template.label}</span>
                    <span className="text-muted-foreground text-xs">
                      {researchVendorName(template.vendor, t)}
                    </span>
                  </div>
                  {template.isSystem ? (
                    <Badge variant="outline">{t('researchProviderTemplates.templateSystem')}</Badge>
                  ) : null}
                  <div className="flex items-center gap-2">
                    <Switch
                      checked={on}
                      disabled={ctrl.isToggling}
                      aria-label={t(
                        on
                          ? 'researchProviderTemplates.switchOff'
                          : 'researchProviderTemplates.switchOn',
                        { name: template.label },
                      )}
                      onCheckedChange={(checked) => void ctrl.toggle(template.id, checked)}
                    />
                    <span className="text-xs">
                      {t(
                        on
                          ? 'researchProviderTemplates.stateOn'
                          : 'researchProviderTemplates.stateOff',
                      )}
                    </span>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => ctrl.openEdit(template.id)}>
                    <Pencil className="me-1 size-4" />
                    {t('researchProviderEdit.edit')}
                  </Button>
                </li>
              );
            })}
          </ul>
          {ctrl.errorKey !== null ? (
            <p role="alert" className="text-destructive text-xs">
              {t(ctrl.errorKey)}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('researchProviderTemplates.close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ResearchTemplateEditDialog templateId={ctrl.editingId} onClose={ctrl.closeEdit} />
    </>
  );
}
