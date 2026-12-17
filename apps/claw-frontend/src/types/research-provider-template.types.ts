import type { SanitizedResearchProvider } from '@/types/research.types';

/** One engine of a template. The overlay is what choosing it merges into a row's public config (never a key). */
export type ResearchProviderTemplateEngine = {
  id: string;
  label: string;
  overlay?: Record<string, unknown>;
};

/** A vendor template as the admin screen shows it. No key, no mapping internals. */
export type ResearchProviderTemplate = {
  id: string;
  slug: string;
  vendor: string;
  label: string;
  description: string | null;
  kind: string;
  baseUrl: string;
  engines: ResearchProviderTemplateEngine[];
  needsKey: boolean;
  blank: boolean;
  isSystem: boolean;
  /** False when an admin switched the template off; missing means on. */
  enabled?: boolean;
  timeoutMs: number;
  defaultPriority: number;
  costMicroUsdPerCall: number | null;
};

/** A provider row as the admin list returns it, with the fields the template work adds. */
export type ResearchProviderAdminRow = SanitizedResearchProvider & {
  needsKey?: boolean;
  vendor?: string | null;
  creditExhaustedAt?: string | null;
};

export type ResearchProviderTemplateForm = {
  templateId: string;
  name: string;
  engineId: string;
  apiKey: string;
  baseUrl: string;
  priority: string;
  timeoutMs: string;
  costMicroUsdPerCall: string;
  allowlistDomains: string;
  blocklistDomains: string;
  mappingJson: string;
};

/** One template with its config, for the template edit dialog. */
export type ResearchProviderTemplateDetail = ResearchProviderTemplate & {
  config: Record<string, unknown>;
  deepResearchOnly: boolean;
};

/** What the template edit sends (`PATCH /research/search-provider-templates/:id`): only what changed. */
export type UpdateResearchTemplateRequest = {
  label?: string;
  description?: string | null;
  baseUrl?: string;
  timeoutMs?: number;
  defaultPriority?: number;
  costMicroUsdPerCall?: number | null;
  deepResearchOnly?: boolean;
  enabled?: boolean;
  config?: Record<string, unknown>;
};

/** The template edit form as typed. */
export type ResearchTemplateEditForm = {
  label: string;
  description: string;
  baseUrl: string;
  timeoutMs: string;
  defaultPriority: string;
  costMicroUsdPerCall: string;
  deepResearchOnly: boolean;
  configJson: string;
};

/** Per vendor: how many of its rows hold a key. */
export type ResearchVendorKeyState = { vendor: string; stored: number; total: number };

export type CreateFromTemplateRequest = {
  templateId: string;
  name: string;
  apiKey?: string;
  engineId?: string;
  overrides?: {
    baseUrl?: string;
    priority?: number;
    timeoutMs?: number;
    costMicroUsdPerCall?: number;
    allowlistDomains?: string[];
    blocklistDomains?: string[];
    publicConfig?: Record<string, unknown>;
  };
};

export type ResearchProviderTryResult = {
  ok: boolean;
  latencyMs: number;
  query: string;
  results: Array<{ title: string; url: string; snippet: string | null }>;
  errorMessage?: string;
  /** The server's fixed sentence for a failure; the only error text the screen shows. */
  reason?: string;
};

export type ResearchProviderVendorKeyResult = { vendor: string; updated: number; enabled: number };

export type ResearchProviderUsage = {
  providerId: string;
  name: string;
  runs: number;
  sameVendorRows: string[];
  onlyAskableProvider: boolean;
  deepResearchOnly: boolean;
};

export type ResearchProviderTemplateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: readonly ResearchProviderTemplate[];
  onCreated?: (provider: SanitizedResearchProvider) => void;
};

export type ResearchProviderVendorKeyDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: readonly ResearchProviderTemplate[];
  /** Opens with this vendor chosen. */
  initialVendor?: string;
  /** Whether a key is stored, per vendor, shown under the vendor choice. */
  states?: readonly ResearchVendorKeyState[];
};

export type ResearchProviderTryPanelProps = {
  result: ResearchProviderTryResult | null;
  isPending: boolean;
  /** The admin's own sample text; the box is shown only when a change handler is given. */
  sample?: string;
  onSampleChange?: (sample: string) => void;
  /** Runs the Try again with the typed sample. */
  onTry?: () => void;
};

export type ResearchProviderDeleteConfirmProps = {
  provider: SanitizedResearchProvider | null;
  onConfirm: () => void;
  onCancel: () => void;
  isPending: boolean;
};

export type ResearchProviderRowActionsProps = {
  provider: ResearchProviderAdminRow;
  canWrite: boolean;
  /** The engines of the row's template, for the Duplicate choice. */
  engines?: readonly ResearchProviderTemplateEngine[];
};

export type ResearchProviderVendorBarProps = {
  providers: readonly SanitizedResearchProvider[];
  templates: readonly ResearchProviderTemplate[];
  /** '' = every vendor. */
  vendor: string;
  onVendorChange: (vendor: string) => void;
  canWrite: boolean;
};

export type ResearchProviderEnableSwitchProps = {
  provider: ResearchProviderAdminRow;
  canWrite: boolean;
};

export type UseResearchTemplateDialogReturn = {
  form: ResearchProviderTemplateForm;
  template: ResearchProviderTemplate | undefined;
  setField: (key: keyof ResearchProviderTemplateForm, value: string) => void;
  chooseTemplate: (id: string) => void;
  submit: () => Promise<void>;
  isSaving: boolean;
  isTrying: boolean;
  canSubmit: boolean;
  errorKey: string | null;
  tryResult: ResearchProviderTryResult | null;
  reset: () => void;
};

export type UseResearchVendorKeyDialogReturn = {
  vendors: string[];
  vendor: string;
  setVendor: (vendor: string) => void;
  apiKey: string;
  setApiKey: (apiKey: string) => void;
  enableDefaults: boolean;
  setEnableDefaults: (value: boolean) => void;
  submit: () => Promise<void>;
  isSaving: boolean;
  canSubmit: boolean;
  updated: number | null;
  errorKey: string | null;
  reset: () => void;
};

export type UseResearchProviderRowActionsReturn = {
  isDuplicateOpen: boolean;
  duplicateEngineId: string;
  setDuplicateEngineId: (id: string) => void;
  openDuplicate: () => void;
  closeDuplicate: () => void;
  copyName: string;
  setCopyName: (name: string) => void;
  submitDuplicate: () => Promise<void>;
  isDuplicating: boolean;
  clearCredit: () => Promise<void>;
  isClearingCredit: boolean;
  runTry: () => Promise<void>;
  isTrying: boolean;
  tryResult: ResearchProviderTryResult | null;
  /** The admin's own sample text for the Try; empty means the safe default for the row. */
  sample: string;
  setSample: (sample: string) => void;
  errorKey: string | null;
};

export type ResearchTemplatesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  templates: readonly ResearchProviderTemplate[];
};

export type ResearchTemplateEditDialogProps = {
  /** The template being edited; '' keeps the dialog closed. */
  templateId: string;
  onClose: () => void;
};

export type UseResearchTemplateEditReturn = {
  form: ResearchTemplateEditForm;
  setField: <K extends keyof ResearchTemplateEditForm>(
    key: K,
    value: ResearchTemplateEditForm[K],
  ) => void;
  isLoading: boolean;
  isSaving: boolean;
  /** The template could not be read (gone, or its config is unreadable): saving a config replaces it. */
  loadFailed: boolean;
  errorKey: string | null;
  submit: () => Promise<boolean>;
};

export type ResearchTemplateTextFieldProps = {
  id: string;
  label: string;
  value: string;
  disabled: boolean;
  ltr?: boolean;
  onChange: (value: string) => void;
};
