import { useState } from 'react';

import type {
  ResearchProviderTemplate,
  UseResearchVendorKeyDialogReturn,
} from '@/types/research-provider-template.types';
import {
  researchTemplateErrorKey,
  vendorsOf,
} from '@/utilities/research-provider-template.utility';

import { useSetVendorKey } from './use-research-provider-templates';

/** One key for every row of a vendor. The key is cleared the moment it is sent. */
export function useResearchVendorKeyDialog(
  templates: readonly ResearchProviderTemplate[],
  initialVendor = '',
): UseResearchVendorKeyDialogReturn {
  const setVendorKey = useSetVendorKey();
  const [vendor, setVendor] = useState(initialVendor);
  const [apiKey, setApiKey] = useState('');
  const [enableDefaults, setEnableDefaults] = useState(false);
  const [updated, setUpdated] = useState<number | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    if (setVendorKey.isPending) {
      return;
    }
    setErrorKey(null);
    try {
      const result = await setVendorKey.mutateAsync({
        vendor,
        apiKey: apiKey.trim(),
        enableDefaults,
      });
      setApiKey('');
      setUpdated(result.updated);
    } catch (error) {
      setErrorKey(researchTemplateErrorKey(error));
    }
  };

  return {
    vendors: vendorsOf(templates),
    vendor,
    setVendor,
    apiKey,
    setApiKey,
    enableDefaults,
    setEnableDefaults,
    submit,
    isSaving: setVendorKey.isPending,
    canSubmit: vendor.length > 0 && apiKey.trim().length > 0 && updated === null,
    updated,
    errorKey,
    reset: () => {
      setVendor('');
      setApiKey('');
      setEnableDefaults(false);
      setUpdated(null);
      setErrorKey(null);
    },
  };
}
