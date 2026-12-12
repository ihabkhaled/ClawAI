import type { ReactElement } from 'react';

import { RegistrySettingFailureAlert } from '@/components/admin/registry-settings/registry-setting-failure-alert';
import { RegistrySettingValueField } from '@/components/admin/registry-settings/registry-setting-value-field';
import { ConfirmDialog } from '@/components/common/confirm-dialog';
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
import { RegistrySettingDanger } from '@/enums/registry-setting.enum';
import { useRegistrySettingEditForm } from '@/hooks/admin/use-registry-setting-edit-form';
import { useRegistrySettingText } from '@/hooks/admin/use-registry-setting-text';
import type { RegistrySettingDialogProps } from '@/types/registry-settings-ui.types';

/**
 * Edits one key: the control its definition asks for, a required reason, and the version the admin saw.
 * A danger-tier key asks once more before it is sent. The server's bounds and sentences are shown as given.
 */
export function RegistrySettingEditDialog({
  scope,
  setting,
  onClose,
}: RegistrySettingDialogProps): ReactElement {
  const form = useRegistrySettingEditForm(scope, setting, onClose);
  const { t } = form;
  const text = useRegistrySettingText(setting);
  const fieldId = `${REGISTRY_SETTING_FIELD_ID_PREFIX}-${setting.key}`;
  return (
    <>
      <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
        <DialogContent className="max-w-lg" data-testid="registry-edit-dialog">
          <DialogHeader>
            <DialogTitle className={text.hasTitle ? undefined : 'break-all'}>
              {text.title}
            </DialogTitle>
            {text.hasTitle ? (
              <code className="text-muted-foreground text-xs break-all" dir="ltr">
                {setting.key}
              </code>
            ) : null}
            <DialogDescription>{text.description}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <label htmlFor={fieldId} className="text-sm font-medium">
              {t('registrySettings.form.value')}
              {text.unit === '' ? '' : ` (${text.unit})`}
            </label>
            <RegistrySettingValueField
              id={fieldId}
              setting={setting}
              draft={form.draft}
              onChange={form.setDraft}
              disabled={form.isSaving}
              invalid={form.error !== null}
              t={t}
            />
            <label htmlFor={`${fieldId}-reason`} className="text-sm font-medium">
              {t('registrySettings.form.reason')}
            </label>
            <Textarea
              id={`${fieldId}-reason`}
              value={form.reason}
              rows={2}
              disabled={form.isSaving}
              placeholder={t('registrySettings.form.reasonPlaceholder')}
              onChange={(event) => form.setReason(event.target.value)}
            />
            {form.error === null ? null : (
              <p
                role="alert"
                className="text-destructive text-sm"
                data-testid="registry-edit-error"
              >
                {form.error}
              </p>
            )}
            {form.failure === null ? null : (
              <RegistrySettingFailureAlert failure={form.failure} onReload={form.reload} t={t} />
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={onClose} disabled={form.isSaving}>
              {t('common.cancel')}
            </Button>
            <Button onClick={form.submit} isLoading={form.isSaving}>
              {t('registrySettings.action.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={form.isConfirming}
        onOpenChange={form.setConfirming}
        title={t('registrySettings.confirm.title', { key: setting.key })}
        description={t(
          setting.danger === RegistrySettingDanger.Dangerous
            ? 'registrySettings.confirm.dangerous'
            : 'registrySettings.confirm.caution',
          { value: form.draft },
        )}
        confirmLabel={t('registrySettings.confirm.confirm')}
        cancelLabel={t('common.cancel')}
        onConfirm={form.confirm}
        isConfirming={form.isSaving}
      />
    </>
  );
}
