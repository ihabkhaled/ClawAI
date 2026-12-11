import { useState } from 'react';

import { PLUGIN_SERVER_EMPTY_FORM } from '@/constants/plugin-servers.constants';
import { useTranslation } from '@/lib/i18n';
import type {
  PluginServerFormValues,
  PluginServerView,
  UseAddPluginServerDialogReturn,
} from '@/types/plugin-servers.types';
import {
  addServerStep,
  buildCreateServerRequest,
  isServerFormComplete,
  pluginServerErrorKey,
} from '@/utilities/plugin-servers.utility';

import { useCreatePluginServer } from './use-create-plugin-server';

/**
 * The Add server dialog: the form (name, https address, a header key or an OAuth client, risk
 * consent), then the tools step, or the sign-in step for an OAuth server. Nothing is sent until
 * the user ticks the consent box, and the key is dropped from state as soon as it is sent.
 */
export function useAddPluginServerDialog(onClose: () => void): UseAddPluginServerDialogReturn {
  const { t } = useTranslation();
  const create = useCreatePluginServer();
  const [values, setValues] = useState<PluginServerFormValues>(PLUGIN_SERVER_EMPTY_FORM);
  const [created, setCreated] = useState<PluginServerView | undefined>(undefined);

  const canSubmit = isServerFormComplete(values) && !create.isPending;

  return {
    step: addServerStep(created),
    values,
    setValue: (key, value) => {
      setValues((current) => ({ ...current, [key]: value }));
    },
    canSubmit,
    isSubmitting: create.isPending,
    submit: () => {
      if (!canSubmit) {
        return;
      }
      create.mutate(buildCreateServerRequest(values), {
        onSuccess: (server) => {
          setValues((current) => ({ ...current, headerValue: '' }));
          if (server === undefined) {
            onClose();
          } else {
            setCreated(server);
          }
        },
      });
    },
    errorMessage: create.error === null ? null : t(pluginServerErrorKey(create.error)),
    created,
  };
}
