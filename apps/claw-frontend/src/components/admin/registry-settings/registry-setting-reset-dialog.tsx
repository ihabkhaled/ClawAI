import type { ReactElement } from 'react';

import { RegistrySettingFailureAlert } from '@/components/admin/registry-settings/registry-setting-failure-alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { REGISTRY_SETTING_FIELD_ID_PREFIX } from '@/constants/registry-settings.constants';
import { useRegistrySettingResetForm } from '@/hooks/admin/use-registry-setting-reset-form';
import type { RegistrySettingDialogProps } from '@/types/registry-settings-ui.types';
import { formatRegistrySettingValue } from '@/utilities/registry-settings-display.utility';

/** Confirms putting a setting back to its seeded default, with a reason for the history. */
export function RegistrySettingResetDialog({
  scope,
  setting,
  onClose,
}: RegistrySettingDialogProps): ReactElement {
  const form = useRegistrySettingResetForm(scope, setting, onClose);
  const { t } = form;
  const fieldId = `${REGISTRY_SETTING_FIELD_ID_PREFIX}-${setting.key}-reset-reason`;
  const fallback = setting.default === null ? '' : formatRegistrySettingValue(setting.default, t);
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-md" data-testid="registry-reset-dialog">
        <DialogHeader>
          <DialogTitle className="break-all">{t('registrySettings.reset.title')}</DialogTitle>
          <DialogDescription>
            {t('registrySettings.reset.description', { key: setting.key, value: fallback })}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <label htmlFor={fieldId} className="text-sm font-medium">
            {t('registrySettings.form.reason')}
          </label>
          <Textarea
            id={fieldId}
            value={form.reason}
            rows={2}
            disabled={form.isResetting}
            placeholder={t('registrySettings.form.reasonPlaceholder')}
            onChange={(event) => form.setReason(event.target.value)}
          />
          {form.error === null ? null : (
            <p role="alert" className="text-destructive text-sm">
              {form.error}
            </p>
          )}
          {form.failure === null ? null : (
            <RegistrySettingFailureAlert failure={form.failure} onReload={form.reload} t={t} />
          )}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={form.isResetting}>
            {t('common.cancel')}
          </Button>
          <Button variant="destructive" onClick={form.submit} isLoading={form.isResetting}>
            {t('registrySettings.reset.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
