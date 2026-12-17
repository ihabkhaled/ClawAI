'use client';

import { PasswordInput } from '@/components/common/password-input';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useResearchVendorKeyDialog } from '@/hooks/research/use-research-vendor-key-dialog';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderVendorKeyDialogProps } from '@/types/research-provider-template.types';
import { researchVendorName } from '@/utilities/research-provider-admin.utility';

/** One key fills every row of one vendor. It is typed once, sent once and never shown again. */
export function ResearchVendorKeyDialog({
  open,
  onOpenChange,
  templates,
  initialVendor,
  states = [],
}: ResearchProviderVendorKeyDialogProps): React.ReactElement {
  const { t } = useTranslation();
  const ctrl = useResearchVendorKeyDialog(templates, initialVendor);
  const state = states.find((candidate) => candidate.vendor === ctrl.vendor);
  const close = (next: boolean): void => {
    if (ctrl.isSaving) {
      return;
    }
    if (!next) {
      ctrl.reset();
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('researchProviderTemplates.vendorTitle')}</DialogTitle>
          <DialogDescription>{t('researchProviderTemplates.vendorDescription')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void ctrl.submit();
          }}
        >
          <div className="flex flex-col gap-1">
            <label htmlFor="rpv-vendor" className="text-sm font-medium">
              {t('researchProviderTemplates.vendor')}
            </label>
            <Select value={ctrl.vendor} onValueChange={ctrl.setVendor}>
              <SelectTrigger id="rpv-vendor">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ctrl.vendors.map((vendor) => (
                  <SelectItem key={vendor} value={vendor}>
                    {researchVendorName(vendor, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {state !== undefined ? (
              <p className="text-muted-foreground text-xs">
                {t('researchProviderTemplates.vendorKeyState', {
                  vendor: researchVendorName(state.vendor, t),
                  stored: state.stored,
                  total: state.total,
                })}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="rpv-key" className="text-sm font-medium">
              {t('researchProviderTemplates.vendorApiKey')}
            </label>
            <PasswordInput
              id="rpv-key"
              autoComplete="off"
              value={ctrl.apiKey}
              onChange={(event) => ctrl.setApiKey(event.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              {t('researchProviderTemplates.apiKeyHint')}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="rpv-defaults"
              checked={ctrl.enableDefaults}
              onCheckedChange={(checked) => ctrl.setEnableDefaults(checked === true)}
            />
            <label htmlFor="rpv-defaults" className="text-sm">
              {t('researchProviderTemplates.enableDefaults')}
            </label>
          </div>
          {ctrl.updated !== null ? (
            <p role="status" className="text-sm">
              {t('researchProviderTemplates.vendorSaved', { count: ctrl.updated })}
            </p>
          ) : null}
          {ctrl.errorKey !== null ? (
            <p
              role="alert"
              className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-2 text-xs"
            >
              {t(ctrl.errorKey)}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => close(false)}
              disabled={ctrl.isSaving}
            >
              {t('researchProviderTemplates.close')}
            </Button>
            {ctrl.updated === null ? (
              <Button type="submit" disabled={!ctrl.canSubmit || ctrl.isSaving}>
                {ctrl.isSaving
                  ? t('researchProviderTemplates.saving')
                  : t('researchProviderTemplates.save')}
              </Button>
            ) : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
