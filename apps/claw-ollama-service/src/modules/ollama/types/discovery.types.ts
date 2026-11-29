import type {
  CandidateStatus,
  DiscoveryRunStatus,
  DiscoverySource,
  DiscoverySourceType,
  DownloadStatus,
  ModelCategory,
  ModelDiscoveryCandidate,
  ModelDiscoveryRun,
  RuntimeType,
} from '../../../generated/prisma';
import { type BusinessCategory } from '../../../common/enums/business-category.enum';

export type DiscoverySourcePublic = DiscoverySource;

export type DiscoveryRunPublic = ModelDiscoveryRun;

export type DiscoveryRunWithCounts = ModelDiscoveryRun & {
  source: DiscoverySource;
};

export type CandidatePublic = ModelDiscoveryCandidate;

/** One search-result card as the listing scan reads it, trimmed. */
export type LibraryItemMatch = {
  slug: string;
  displayName: string;
  description: string;
};

/**
 * Where each marker the listing scan looks for starts in the page, in order, so a
 * question like "the first `>` after here" is a binary search, not a re-scan.
 */
export type LibraryHtmlIndex = {
  anchors: number[];
  hrefs: number[];
  tagEnds: number[];
  tagStarts: number[];
  titleOpens: number[];
  summaryOpens: number[];
};

/**
 * What one `<a` produced: the card (null when it is not one) and where the scan
 * goes next (-1 when no later anchor can match either).
 */
export type LibraryCardRead = {
  item: LibraryItemMatch | null;
  resumeAt: number;
};

/** What opens and closes a text block of a card, and how much text it must hold. */
export type LibraryBlockKind = {
  open: string;
  close: string;
  minTextLength: number;
};

/** The title block and the summary block that follow an anchor. */
export type LibraryCardText = {
  title: LibraryTextBlock;
  summary: LibraryTextBlock;
};

/** A `<h2 …>text</h2>` or `<p …>text</p>` block: where it starts, its text, where it ends. */
export type LibraryTextBlock = {
  start: number;
  textStart: number;
  textEnd: number;
  end: number;
};

export type DiscoveredModel = {
  name: string;
  tag: string;
  displayName: string;
  ollamaName: string;
  description: string | null;
  sizeBytes: bigint | null;
  parameterCount: string | null;
  familyName: string | null;
  runtime: RuntimeType;
  capabilities: string[];
  sourceUrl: string | null;
  downloadStatus: DownloadStatus;
};

export type ClassifiedModel = DiscoveredModel & {
  suggestedCategory: ModelCategory;
  businessCategories: string[];
  hardwareProfiles: string[];
  confidence: number;
};

export type CandidateFilter = {
  status?: CandidateStatus;
  runId?: string;
  category?: ModelCategory;
  downloadStatus?: DownloadStatus;
  search?: string;
  page: number;
  pageSize: number;
};

export type RunFilter = {
  sourceId?: string;
  status?: DiscoveryRunStatus;
  page: number;
  pageSize: number;
};

export type PaginatedCandidates = {
  data: CandidatePublic[];
  total: number;
  page: number;
  pageSize: number;
};

export type PaginatedRuns = {
  data: DiscoveryRunWithCounts[];
  total: number;
  page: number;
  pageSize: number;
};

export type DiscoveryTriggerInput = {
  sourceId?: string;
  isDryRun: boolean;
  triggeredBy: string;
};

export type DiscoveryTriggerResult = {
  runId: string;
  status: DiscoveryRunStatus;
};

export type CreateSourceInput = {
  name: string;
  type: DiscoverySourceType;
  baseUrl: string;
  isEnabled: boolean;
  categories: string[];
  maxResults: number;
  minQuality: number;
};

export type UpdateSourceInput = Partial<CreateSourceInput>;

export type ApproveCandidateInput = {
  candidateId: string;
  overrides?: {
    displayName?: string;
    category?: ModelCategory;
    businessCategories?: string[];
    hardwareProfiles?: string[];
    description?: string;
    isRecommended?: boolean;
  };
};

export type RejectCandidateInput = {
  candidateId: string;
  reason: string;
};

export type BulkApproveInput = {
  candidateIds: string[];
};

export type HardwarePackInfo = {
  profile: string;
  label: string;
  description: string;
  maxModelSizeBytes: string;
  recommendedModels: string[];
};

export type InstallPackInput = {
  profile: string;
};

export type InstallPackResult = {
  profile: string;
  queued: number;
  alreadyInstalled: number;
  pullJobIds: string[];
};

export type PipelineResult = {
  discovered: number;
  imported: number;
  skipped: number;
  failed: number;
  candidateIds: string[];
};

export type CreateCatalogEntryServiceInput = {
  name: string;
  tag: string;
  displayName: string;
  category: ModelCategory;
  description: string | null;
  parameterCount: string | null;
  runtime: RuntimeType;
  ollamaName: string | null;
  isRecommended: boolean;
  capabilities: string[];
  businessCategories: string[];
  hardwareProfiles: string[];
};

export type UpdateCatalogEntryServiceInput = Partial<CreateCatalogEntryServiceInput>;

export type LibraryListing = {
  slug: string;
  displayName: string;
  description: string;
};

export type ClassifierInput = {
  name: string;
  tag: string;
  displayName: string;
  description: string | null;
  capabilities: string[];
};

export type ClassifierResult = {
  category: ModelCategory;
  businessCategories: BusinessCategory[];
  confidence: number;
};

export type ParsedOllamaName = {
  name: string;
  tag: string;
};

export type CatalogDedupRef = {
  name: string;
  tag: string;
  ollamaName?: string | null;
};

export type InstalledDedupRef = {
  name: string;
  tag: string;
};

export type RankableModel = {
  name: string;
  tag: string;
  familyName: string | null;
  sizeBytes: bigint | null;
  capabilities: string[];
};
