import type { ResearchCatalogImportOutcome } from '@/enums/research-catalog-import-outcome.enum';
import type { ResearchCatalogImportProblem } from '@/enums/research-catalog-import-problem.enum';
import type { ResearchCatalogProbeRunStatus } from '@/enums/research-catalog-probe-run-status.enum';

/** The admin text of the catalogue tools (import, whole-catalogue probe, reading blocks), one object per language. */
export type ResearchCatalogToolsTranslation = {
  importer: {
    title: string;
    hint: string;
    pasteLabel: string;
    pastePlaceholder: string;
    fileLabel: string;
    preview: string;
    importNow: string;
    clear: string;
    working: string;
    summary: string;
    errorsFound: string;
    lineProblem: string;
    nothingToRead: string;
    done: string;
    unknownList: string;
    problems: Record<ResearchCatalogImportProblem, string>;
    failures: Record<
      Exclude<
        ResearchCatalogImportOutcome,
        | ResearchCatalogImportOutcome.IDLE
        | ResearchCatalogImportOutcome.PREVIEWED
        | ResearchCatalogImportOutcome.IMPORTED
      >,
      string
    >;
  };
  probeRun: {
    title: string;
    description: string;
    countryLabel: string;
    start: string;
    starting: string;
    cancel: string;
    progress: string;
    noRuns: string;
    startFailed: string;
    nightly: string;
    stopping: string;
    statuses: Record<ResearchCatalogProbeRunStatus, string>;
  };
  block: {
    title: string;
    description: string;
    domainLabel: string;
    reasonLabel: string;
    referenceLabel: string;
    add: string;
    remove: string;
    empty: string;
    loadFailed: string;
    exists: string;
    failed: string;
    columns: { domain: string; reason: string; reference: string; added: string; actions: string };
  };
};
