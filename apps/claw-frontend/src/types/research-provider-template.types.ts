import type { SanitizedResearchProvider } from '@/types/research.types';

/** A vendor template as the admin screen shows it. No key, no mapping internals. */
export type ResearchProviderTemplate = {
  id: string;
  slug: string;
  vendor: string;
  label: string;
  description: string | null;
  kind: string;
  baseUrl: string;
  engines: Array<{ id: string; label: string }>;
  needsKey: boolean;
  blank: boolean;
  isSystem: boolean;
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
};

export type ResearchProviderTryPanelProps = {
  result: ResearchProviderTryResult | null;
  isPending: boolean;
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
  errorKey: string | null;
};
