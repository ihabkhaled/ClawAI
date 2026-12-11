import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PLUGIN_SERVER_DIALOG_KEYS } from '@/constants/plugin-servers.constants';
import { PluginServerDialogStep } from '@/enums/plugin-server-dialog-step.enum';
import { useAddPluginServerDialog } from '@/hooks/plugins/use-add-plugin-server-dialog';
import type {
  AddPluginServerBodyProps,
  AddPluginServerDialogProps,
} from '@/types/plugin-servers.types';

import { AddPluginServerForm } from './add-plugin-server-form';
import { PluginServerSignInStep } from './plugin-server-sign-in-step';
import { PluginServerToolsPanel } from './plugin-server-tools-panel';

/** Add a server: the form, then its tools with a switch each, or a sign-in for an OAuth server. */
export function AddPluginServerDialog({
  open,
  onClose,
  t,
}: AddPluginServerDialogProps): React.ReactElement {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          onClose();
        }
      }}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {open ? <AddPluginServerBody onClose={onClose} t={t} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/** Mounted only while the dialog is open, so closing it throws the form (and the key) away. */
function AddPluginServerBody({ onClose, t }: AddPluginServerBodyProps): React.ReactElement {
  const state = useAddPluginServerDialog(onClose);
  const keys = PLUGIN_SERVER_DIALOG_KEYS[state.step];
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(keys.title)}</DialogTitle>
        <DialogDescription>{t(keys.description)}</DialogDescription>
      </DialogHeader>
      {state.step === PluginServerDialogStep.Form ? (
        <AddPluginServerForm state={state} onCancel={onClose} t={t} />
      ) : null}
      {state.step === PluginServerDialogStep.Tools && state.created !== undefined ? (
        <PluginServerToolsPanel server={state.created} onDone={onClose} t={t} />
      ) : null}
      {state.step === PluginServerDialogStep.SignIn && state.created !== undefined ? (
        <PluginServerSignInStep server={state.created} onLater={onClose} t={t} />
      ) : null}
    </>
  );
}
