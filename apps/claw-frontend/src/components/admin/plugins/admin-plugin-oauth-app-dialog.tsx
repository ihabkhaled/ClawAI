import { AdminPluginOAuthAppForm } from '@/components/admin/plugins/admin-plugin-oauth-app-form';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { PluginOAuthAppDialogProps } from '@/types/plugin-oauth-apps.types';

/** Add or edit a platform app. The form mounts only while open, so closing drops what was typed, the secret included. */
export function AdminPluginOAuthAppDialog({
  open,
  initial,
  isSaving,
  errorKey,
  onSave,
  onClose,
  t,
}: PluginOAuthAppDialogProps): React.ReactElement {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {initial === null
              ? t('pluginConnect.admin.addTitle')
              : t('pluginConnect.admin.editTitle', { value: initial.name })}
          </DialogTitle>
          <DialogDescription>{t('pluginConnect.admin.dialogHelp')}</DialogDescription>
        </DialogHeader>
        {open ? (
          <AdminPluginOAuthAppForm
            initial={initial}
            isSaving={isSaving}
            errorKey={errorKey}
            onSave={onSave}
            onCancel={onClose}
            t={t}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
