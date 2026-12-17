import { useState } from 'react';

import { researchTemplateErrorKey } from '@/utilities/research-provider-template.utility';

import { useUpdateTemplate } from './use-research-provider-templates';

/** The templates list: which template is being edited, and the one-click on/off of each. */
export function useResearchTemplatesDialog(): {
  editingId: string;
  openEdit: (id: string) => void;
  closeEdit: () => void;
  toggle: (id: string, enabled: boolean) => Promise<void>;
  isToggling: boolean;
  errorKey: string | null;
} {
  const update = useUpdateTemplate();
  const [editingId, setEditingId] = useState('');
  const [errorKey, setErrorKey] = useState<string | null>(null);
  return {
    editingId,
    openEdit: setEditingId,
    closeEdit: () => setEditingId(''),
    toggle: async (id, enabled) => {
      if (update.isPending) {
        return;
      }
      setErrorKey(null);
      try {
        await update.mutateAsync({ id, body: { enabled } });
      } catch (error) {
        setErrorKey(researchTemplateErrorKey(error));
      }
    },
    isToggling: update.isPending,
    errorKey,
  };
}
