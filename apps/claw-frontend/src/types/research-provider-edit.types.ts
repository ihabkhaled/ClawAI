import type { TranslateFunction } from '@/types/i18n.types';
import type {
  ResearchProviderTemplate,
  ResearchProviderTemplateEngine,
} from '@/types/research-provider-template.types';
import type { SanitizedResearchProvider } from '@/types/research.types';

/** What research-service's update route accepts from this screen (`PATCH /research/search-providers/:id`). */
export type UpdateResearchProviderRequest = {
  name?: string;
  baseUrl?: string;
  secretConfig?: Record<string, string>;
  enabled?: boolean;
  priority?: number;
  timeoutMs?: number;
  allowlistDomains?: string[];
  blocklistDomains?: string[];
  publicConfig?: Record<string, unknown>;
};

export type UpdateResearchProviderVariables = { id: string; body: UpdateResearchProviderRequest };

/** The edit form as typed: numbers and domain lists stay text until they are checked. */
export type ResearchProviderEditForm = {
  name: string;
  baseUrl: string;
  /** Write-only. Empty keeps the stored key. */
  apiKey: string;
  enabled: boolean;
  priority: string;
  timeoutMs: string;
  /** One domain per line. */
  allowlistDomains: string;
  blocklistDomains: string;
  /** The engine of the row's template; '' when the row has none. */
  engineId: string;
  /** The mapping as JSON text; '' when the row has none. */
  mappingJson: string;
};

export type SetResearchProviderEditField = <K extends keyof ResearchProviderEditForm>(
  key: K,
  value: ResearchProviderEditForm[K],
) => void;

export type ResearchProviderEditFieldsProps = {
  form: ResearchProviderEditForm;
  onSetField: SetResearchProviderEditField;
  t: TranslateFunction;
  hasStoredKey: boolean;
  disabled: boolean;
  /** The engines the row's template offers; empty hides the engine choice. */
  engines?: readonly ResearchProviderTemplateEngine[];
};

export type ResearchProviderEditDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  provider: SanitizedResearchProvider | null;
  form: ResearchProviderEditForm;
  onSetField: SetResearchProviderEditField;
  onSubmit: () => void;
  isSaving: boolean;
  /** An i18n key, never server text. */
  errorKey: string | null;
  /** The provider was deleted by someone else: saving is pointless. */
  isGone: boolean;
  engines?: readonly ResearchProviderTemplateEngine[];
};

export type UseResearchProviderEditReturn = {
  editing: SanitizedResearchProvider | null;
  form: ResearchProviderEditForm;
  setField: SetResearchProviderEditField;
  openEdit: (provider: SanitizedResearchProvider) => void;
  close: () => void;
  submit: () => Promise<void>;
  isSaving: boolean;
  errorKey: string | null;
  isGone: boolean;
  /** The engines of the template the edited row was made from. */
  engines: readonly ResearchProviderTemplateEngine[];
};

export type ResearchProviderListView = {
  query: string;
  setQuery: (query: string) => void;
  /** '' = every vendor. */
  vendor: string;
  setVendor: (vendor: string) => void;
  rows: SanitizedResearchProvider[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  goToPage: (page: number) => void;
  setPageSize: (size: number) => void;
};

export type ResearchProviderTableProps = {
  t: TranslateFunction;
  view: ResearchProviderListView;
  canWrite: boolean;
  isDeletePending: boolean;
  templates: readonly ResearchProviderTemplate[];
  onEdit: (provider: SanitizedResearchProvider) => void;
  onDelete: (provider: SanitizedResearchProvider) => void;
};
