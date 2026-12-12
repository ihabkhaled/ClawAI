import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';

import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseRegistrySettingWriteReturn } from '@/types/registry-settings-ui.types';
import { showToast } from '@/utilities';
import { registryFailureOf } from '@/utilities/registry-settings.utility';

/**
 * One write (save or reset) of a registry setting. A refusal is not toasted: the dialog shows the
 * server's sentence next to the field, so a conflict or a bound stays on screen until the admin acts.
 * A save reloads the list, so the row, its version and its "default" badge come from the server.
 */
export function useRegistrySettingWrite<TBody>(
  scope: string,
  send: (key: string, body: TBody) => Promise<unknown>,
  savedKey: string,
  onDone: () => void,
): UseRegistrySettingWriteReturn<TBody> {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: (input: { key: string; body: TBody }) => send(input.key, input.body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.registrySettings(scope) });
      showToast.success({ title: t(savedKey) });
      onDone();
    },
  });
  const { mutate, reset } = mutation;
  const write = useCallback((key: string, body: TBody): void => mutate({ key, body }), [mutate]);
  const failure = useMemo(
    () => (mutation.error === null ? null : registryFailureOf(mutation.error)),
    [mutation.error],
  );
  return { write, isWriting: mutation.isPending, failure, clearFailure: reset };
}
