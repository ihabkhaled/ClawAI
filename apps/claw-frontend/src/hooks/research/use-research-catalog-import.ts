import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { RESEARCH_CATALOG_IMPORT_MAX_CHARS } from '@/constants/research-catalog-tools.constants';
import { RESEARCH_CATALOG_QUERY_KEY } from '@/constants/research-catalog.constants';
import { ResearchCatalogImportOutcome } from '@/enums/research-catalog-import-outcome.enum';
import { researchCatalogToolsRepository } from '@/repositories/research/research-catalog-tools.repository';
import type {
  ResearchCatalogImportParse,
  ResearchCatalogImportSummary,
  UseResearchCatalogImportReturn,
} from '@/types/research-catalog-tools.types';
import { outcomeOfImportFailure } from '@/utilities/research-catalog-import-failure.utility';
import { parseResearchCatalogImport } from '@/utilities/research-catalog-import.utility';

/** Import of probe results: paste or file, a preview with the problems per line, then the write. Admin only. */
export function useResearchCatalogImport(): UseResearchCatalogImportReturn {
  const queryClient = useQueryClient();
  const [text, setTextValue] = useState('');
  const [parse, setParse] = useState<ResearchCatalogImportParse | null>(null);
  const [summary, setSummary] = useState<ResearchCatalogImportSummary | null>(null);
  const [outcome, setOutcome] = useState(ResearchCatalogImportOutcome.IDLE);
  const [isBusy, setIsBusy] = useState(false);

  const reset = (): void => {
    setParse(null);
    setSummary(null);
    setOutcome(ResearchCatalogImportOutcome.IDLE);
  };

  const setText = (next: string): void => {
    setTextValue(next);
    reset();
  };

  const loadFile = async (file: File): Promise<void> => {
    // The size is checked before the file is read, so a huge file never fills memory.
    if (file.size > RESEARCH_CATALOG_IMPORT_MAX_CHARS) {
      setTextValue('');
      setParse(null);
      setSummary(null);
      setOutcome(ResearchCatalogImportOutcome.TOO_LARGE);
      return;
    }
    setText(await file.text());
  };

  const run = async (dryRun: boolean): Promise<void> => {
    const parsed = parseResearchCatalogImport(
      text.slice(0, RESEARCH_CATALOG_IMPORT_MAX_CHARS),
      new Date(),
    );
    setParse(parsed);
    setSummary(null);
    if (parsed.payload === null || parsed.errors.length > 0) {
      setOutcome(ResearchCatalogImportOutcome.PREVIEWED);
      return;
    }
    setIsBusy(true);
    try {
      const result = await researchCatalogToolsRepository.importProbes(parsed.payload, dryRun);
      setSummary(result);
      setOutcome(
        dryRun ? ResearchCatalogImportOutcome.PREVIEWED : ResearchCatalogImportOutcome.IMPORTED,
      );
      if (!dryRun) {
        void queryClient.invalidateQueries({ queryKey: [RESEARCH_CATALOG_QUERY_KEY] });
      }
    } catch (error) {
      setOutcome(outcomeOfImportFailure(error));
    } finally {
      setIsBusy(false);
    }
  };

  return {
    text,
    setText,
    loadFile,
    parse,
    summary,
    outcome,
    isBusy,
    preview: () => run(true),
    importNow: () => run(false),
    clear: () => {
      setTextValue('');
      reset();
    },
  };
}
