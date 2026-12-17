import { useState } from 'react';

import type {
  ResearchProviderAdminRow,
  ResearchProviderTemplateEngine,
  ResearchProviderTryResult,
  UseResearchProviderRowActionsReturn,
} from '@/types/research-provider-template.types';
import { currentEngineId } from '@/utilities/research-provider-admin.utility';
import { researchTemplateErrorKey } from '@/utilities/research-provider-template.utility';

import {
  useClearProviderCredit,
  useDuplicateProvider,
  useTryProvider,
} from './use-research-provider-templates';

/** Duplicate, clear out-of-credit and Try, for one row. */
export function useResearchProviderRowActions(
  provider: ResearchProviderAdminRow,
  engines: readonly ResearchProviderTemplateEngine[] = [],
): UseResearchProviderRowActionsReturn {
  const duplicate = useDuplicateProvider();
  const credit = useClearProviderCredit();
  const tryProvider = useTryProvider();
  const [isDuplicateOpen, setDuplicateOpen] = useState(false);
  const [copyName, setCopyName] = useState('');
  const [duplicateEngineId, setDuplicateEngineId] = useState('');
  const [tryResult, setTryResult] = useState<ResearchProviderTryResult | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [sample, setSample] = useState('');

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
    duplicateEngineId,
    setDuplicateEngineId,
    openDuplicate: () => {
      setErrorKey(null);
      setCopyName(`${provider.name} 2`);
      // A copy on the same engine would be a twin: start on the first other engine.
      const own = currentEngineId(provider.publicConfig, engines);
      setDuplicateEngineId(engines.find((engine) => engine.id !== own)?.id ?? '');
      setDuplicateOpen(true);
    },
    closeDuplicate: () => setDuplicateOpen(false),
    copyName,
    setCopyName,
    submitDuplicate: () =>
      guarded(async () => {
        await duplicate.mutateAsync({
          id: provider.id,
          name: copyName.trim(),
          ...(duplicateEngineId === '' ? {} : { engineId: duplicateEngineId }),
        });
        setDuplicateOpen(false);
      }),
    isDuplicating: duplicate.isPending,
    clearCredit: () => guarded(() => credit.mutateAsync(provider.id)),
    isClearingCredit: credit.isPending,
    runTry: () =>
      guarded(async () => {
        const typed = sample.trim();
        setTryResult(await tryProvider.mutateAsync(provider.id, typed === '' ? undefined : typed));
      }),
    isTrying: tryProvider.isPending,
    tryResult,
    sample,
    setSample,
    errorKey,
  };
}
