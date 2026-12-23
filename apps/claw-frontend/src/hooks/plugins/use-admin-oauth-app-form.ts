import { useState } from 'react';

import type {
  PluginOAuthAppFormErrors,
  PluginOAuthAppFormValues,
  PluginOAuthAppView,
  PutPluginOAuthAppVariables,
} from '@/types/plugin-oauth-apps.types';
import {
  buildOAuthAppBody,
  emptyOAuthAppForm,
  oauthAppFormFromView,
  validateOAuthAppForm,
} from '@/utilities/plugin-oauth-app-form.utility';

/**
 * The add / edit form of an app. The secret box always starts empty, even when editing, and a
 * blank one means "keep the stored secret". Nothing is sent until every field passes its check.
 */
export function useAdminOAuthAppForm(
  initial: PluginOAuthAppView | null,
  onSave: (variables: PutPluginOAuthAppVariables) => void,
) {
  const isEdit = initial !== null;
  const [values, setValues] = useState<PluginOAuthAppFormValues>(
    initial === null ? emptyOAuthAppForm() : oauthAppFormFromView(initial),
  );
  const [errors, setErrors] = useState<PluginOAuthAppFormErrors>({});

  const setField = <K extends keyof PluginOAuthAppFormValues>(
    key: K,
    value: PluginOAuthAppFormValues[K],
  ): void => {
    setValues((current) => ({ ...current, [key]: value }));
  };

  const submit = (): void => {
    const found = validateOAuthAppForm(values, isEdit, initial?.hasSecret ?? false);
    setErrors(found);
    if (Object.keys(found).length === 0) {
      onSave({ name: values.name, body: buildOAuthAppBody(values, initial) });
    }
  };

  return {
    isEdit,
    values,
    errors,
    setField,
    submit,
    hasStoredSecret: initial?.hasSecret ?? false,
  };
}
