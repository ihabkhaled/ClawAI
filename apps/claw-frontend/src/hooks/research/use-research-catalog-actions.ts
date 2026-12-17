import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { RESEARCH_CATALOG_QUERY_KEY } from '@/constants/research-catalog.constants';
import { ResearchCatalogNoticeKind } from '@/enums/research-catalog-notice-kind.enum';
import { researchCatalogRepository } from '@/repositories/research/research-catalog.repository';
import type {
  ResearchCatalogProbeNotice,
  ResearchCatalogSource,
} from '@/types/research-catalog.types';

import { useResearchCatalogText } from './use-research-catalog-text';

/** Row actions: "Probe now" (the product's own fetch path) and the on/off switch. */
export function useResearchCatalogActions(): {
  probingId: string | null;
  notice: ResearchCatalogProbeNotice;
  probe: (source: ResearchCatalogSource) => Promise<void>;
  toggle: (source: ResearchCatalogSource) => Promise<void>;
} {
  const queryClient = useQueryClient();
  const { text, fill } = useResearchCatalogText();
  const [notice, setNotice] = useState<ResearchCatalogProbeNotice>(null);
  const refresh = (): void => {
    void queryClient.invalidateQueries({ queryKey: [RESEARCH_CATALOG_QUERY_KEY] });
  };

  const probeMutation = useMutation({
    mutationFn: (id: string) => researchCatalogRepository.probe(id),
    onSuccess: refresh,
  });
  const toggleMutation = useMutation({
    mutationFn: (source: ResearchCatalogSource) =>
      researchCatalogRepository.update(source.id, { enabled: !source.enabled }),
    onSuccess: refresh,
  });

  const probe = async (source: ResearchCatalogSource): Promise<void> => {
    setNotice(null);
    try {
      const result = await probeMutation.mutateAsync(source.id);
      const verdict = text.verdicts[result.verdict];
      setNotice({
        kind: ResearchCatalogNoticeKind.DONE,
        text: fill(text.probeDone, { domain: source.domain, verdict }),
      });
    } catch (error) {
      console.error('Research catalogue probe failed', error);
      setNotice({ kind: ResearchCatalogNoticeKind.FAILED, text: text.probeFailed });
    }
  };

  const toggle = async (source: ResearchCatalogSource): Promise<void> => {
    setNotice(null);
    try {
      await toggleMutation.mutateAsync(source);
    } catch (error) {
      console.error('Research catalogue toggle failed', error);
      setNotice({ kind: ResearchCatalogNoticeKind.FAILED, text: text.saveFailed });
    }
  };

  return {
    probingId: probeMutation.isPending ? (probeMutation.variables ?? null) : null,
    notice,
    probe,
    toggle,
  };
}
