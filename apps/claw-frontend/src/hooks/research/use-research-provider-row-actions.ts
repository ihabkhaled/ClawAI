import { useState } from 'react';

import type {
  ResearchProviderAdminRow,
  ResearchProviderTryResult,
  UseResearchProviderRowActionsReturn,
} from '@/types/research-provider-template.types';
import { researchTemplateErrorKey } from '@/utilities/research-provider-template.utility';

import {
  useClearProviderCredit,
  useDuplicateProvider,
  useTryProvider,
} from './use-research-provider-templates';

/** Duplicate, clear out-of-credit and Try, for one row. */
export function useResearchProviderRowActions(
  provider: ResearchProviderAdminRow,
): UseResearchProviderRowActionsReturn {
  const duplicate = useDuplicateProvider();
  const credit = useClearProviderCredit();
  const tryProvider = useTryProvider();
  const [isDuplicateOpen, setDuplicateOpen] = useState(false);
  const [copyName, setCopyName] = useState('');
  const [tryResult, setTryResult] = useState<ResearchProviderTryResult | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);

  const guarded = async (action: () => Promise<void>): Promise<void> => {
    setErrorKey(null);
    try {
      await action();
    } catch (error) {
      setErrorKey(researchTemplateErrorKey(error));
    }
  };

  return {
    isDuplicateOpen,
    openDuplicate: () => {
      setErrorKey(null);
      setCopyName(`${provider.name} 2`);
      setDuplicateOpen(true);
    },
    closeDuplicate: () => setDuplicateOpen(false),
    copyName,
    setCopyName,
    submitDuplicate: () =>
      guarded(async () => {
        await duplicate.mutateAsync({ id: provider.id, name: copyName.trim() });
        setDuplicateOpen(false);
      }),
    isDuplicating: duplicate.isPending,
    clearCredit: () => guarded(() => credit.mutateAsync(provider.id)),
    isClearingCredit: credit.isPending,
    runTry: () =>
      guarded(async () => {
        setTryResult(await tryProvider.mutateAsync(provider.id));
      }),
    isTrying: tryProvider.isPending,
    tryResult,
    errorKey,
  };
}
