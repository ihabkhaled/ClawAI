import type { ResearchCatalogImportOutcome } from '@/enums/research-catalog-import-outcome.enum';
import type { ResearchCatalogImportProblem } from '@/enums/research-catalog-import-problem.enum';
import type { ResearchCatalogProbeRunKind } from '@/enums/research-catalog-probe-run-kind.enum';
import type { ResearchCatalogProbeRunStatus } from '@/enums/research-catalog-probe-run-status.enum';
import type { ResearchCatalogVerdict } from '@/enums/research-catalog-verdict.enum';
import type { ResearchReadingBlockError } from '@/enums/research-reading-block-error.enum';

/** One site of an import, as the probe tool writes it. Only the fields the screen checks are named here. */
export type ResearchCatalogImportSite = {
  domain: string;
  verdict: ResearchCatalogVerdict;
  [field: string]: unknown;
};

export type ResearchCatalogImportPayload = {
  runId: string;
  vantage: string;
  sites: ResearchCatalogImportSite[];
};

export type ResearchCatalogImportLineError = {
  line: number;
  problem: ResearchCatalogImportProblem;
};

/** What reading a paste or file gave: the sites that passed and the problems, per line. */
export type ResearchCatalogImportParse = {
  payload: ResearchCatalogImportPayload | null;
  errors: ResearchCatalogImportLineError[];
};

/** The server's answer to an import or a preview. `dryRun` is true when nothing was written. */
export type ResearchCatalogImportSummary = {
  received: number;
  updated: number;
  unknownDomains: string[];
  rejected: number;
  dryRun?: boolean;
};

/** One catalogue-wide probe run (research-service `CatalogProbeRunView`). */
export type ResearchCatalogProbeRun = {
  id: string;
  kind: ResearchCatalogProbeRunKind;
  status: ResearchCatalogProbeRunStatus;
  scopeCountry: string | null;
  scopeType: string | null;
  total: number;
  done: number;
  readable: number;
  failed: number;
  cancelRequested: boolean;
  lastError: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
};

export type ResearchReadingBlock = {
  id: string;
  domain: string;
  reason: string;
  reference: string | null;
  createdBy: string;
  createdAt: string;
};

export type CreateResearchReadingBlockRequest = {
  domain: string;
  reason: string;
  reference?: string;
};

export type UseResearchCatalogImportReturn = {
  text: string;
  setText: (text: string) => void;
  loadFile: (file: File) => Promise<void>;
  parse: ResearchCatalogImportParse | null;
  summary: ResearchCatalogImportSummary | null;
  outcome: ResearchCatalogImportOutcome;
  isBusy: boolean;
  /** Reads the text and asks the server to check it without writing (it is scanned like any upload). */
  preview: () => Promise<void>;
  /** Writes what the preview showed; only after a clean preview. */
  importNow: () => Promise<void>;
  clear: () => void;
};

export type UseResearchCatalogProbeRunsReturn = {
  latest: ResearchCatalogProbeRun | null;
  isActive: boolean;
  isLoading: boolean;
  isStarting: boolean;
  startFailed: boolean;
  start: (country: string) => Promise<void>;
  cancel: () => Promise<void>;
};

export type ResearchReadingBlockFormValues = { domain: string; reason: string; reference: string };

export type UseResearchReadingBlocksReturn = {
  blocks: ResearchReadingBlock[];
  isLoading: boolean;
  isError: boolean;
  values: ResearchReadingBlockFormValues;
  setField: (key: keyof ResearchReadingBlockFormValues, value: string) => void;
  canAdd: boolean;
  isSaving: boolean;
  error: ResearchReadingBlockError | null;
  add: () => Promise<void>;
  remove: (block: ResearchReadingBlock) => Promise<void>;
};
