import { ApiClientError } from '@/services/shared/api-client';
import type {
  CreateFromTemplateRequest,
  ResearchProviderTemplate,
  ResearchProviderTemplateDetail,
  ResearchProviderTemplateForm,
  ResearchTemplateEditForm,
  UpdateResearchTemplateRequest,
} from '@/types/research-provider-template.types';

const STATUS_BAD_REQUEST = 400; // invariant(wire): HTTP status of a refused body
const STATUS_CONFLICT = 409; // invariant(wire): HTTP status of a taken name

export const RESEARCH_TEMPLATE_ERROR_KEYS = {
  nameTaken: 'researchProviderTemplates.errors.nameTaken',
  invalid: 'researchProviderTemplates.errors.invalid',
  failed: 'researchProviderTemplates.errors.failed',
  mappingJson: 'researchProviderTemplates.errors.mappingJson',
  configInvalid: 'researchProviderTemplates.errors.configInvalid',
  templateFields: 'researchProviderTemplates.errors.templateFields',
  nothingChanged: 'researchProviderTemplates.errors.nothingChanged',
  gone: 'researchProviderTemplates.errors.templateGone',
} as const;

const STATUS_NOT_FOUND = 404; // invariant(wire): HTTP status of a template that is gone
const CONFIG_INVALID_CODE = 'CONFIG_INVALID'; // invariant(wire): the server's code for a refused mapping or config

export const EMPTY_TEMPLATE_FORM: ResearchProviderTemplateForm = {
  templateId: '',
  name: '',
  engineId: '',
  apiKey: '',
  baseUrl: '',
  priority: '',
  timeoutMs: '',
  costMicroUsdPerCall: '',
  allowlistDomains: '',
  blocklistDomains: '',
  mappingJson: '',
};

/** The form after the admin picks a template: its name and first engine prefill, the rest stays empty. */
export function formForTemplate(
  template: ResearchProviderTemplate,
  previous: ResearchProviderTemplateForm,
): ResearchProviderTemplateForm {
  const engine = template.engines[0];
  return {
    ...EMPTY_TEMPLATE_FORM,
    apiKey: previous.apiKey,
    templateId: template.id,
    name: engine === undefined ? template.label : `${template.label} ${engine.label}`,
    engineId: engine?.id ?? '',
  };
}

function splitDomains(text: string): string[] {
  return text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function positiveInteger(text: string): number | undefined {
  const value = Number(text.trim());
  return text.trim().length > 0 && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** Why the mapping box cannot be sent, or null. The mapping is optional; empty means "use the template". */
export function mappingJsonError(text: string): string | null {
  if (text.trim().length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? null
      : RESEARCH_TEMPLATE_ERROR_KEYS.mappingJson;
  } catch {
    return RESEARCH_TEMPLATE_ERROR_KEYS.mappingJson;
  }
}

/** The request body. Only what the admin filled is sent; the key goes out here and nowhere else. */
export function buildCreateFromTemplate(
  form: ResearchProviderTemplateForm,
): CreateFromTemplateRequest {
  const overrides: NonNullable<CreateFromTemplateRequest['overrides']> = {};
  const baseUrl = form.baseUrl.trim();
  if (baseUrl.length > 0) {
    overrides.baseUrl = baseUrl;
  }
  const priority = positiveInteger(form.priority);
  if (priority !== undefined) {
    overrides.priority = priority;
  }
  const timeoutMs = positiveInteger(form.timeoutMs);
  if (timeoutMs !== undefined) {
    overrides.timeoutMs = timeoutMs;
  }
  const cost = positiveInteger(form.costMicroUsdPerCall);
  if (cost !== undefined) {
    overrides.costMicroUsdPerCall = cost;
  }
  const allow = splitDomains(form.allowlistDomains);
  if (allow.length > 0) {
    overrides.allowlistDomains = allow;
  }
  const block = splitDomains(form.blocklistDomains);
  if (block.length > 0) {
    overrides.blocklistDomains = block;
  }
  if (form.mappingJson.trim().length > 0) {
    overrides.publicConfig = JSON.parse(form.mappingJson) as Record<string, unknown>;
  }
  const apiKey = form.apiKey.trim();
  return {
    templateId: form.templateId,
    name: form.name.trim(),
    ...(apiKey.length > 0 ? { apiKey } : {}),
    ...(form.engineId.length > 0 ? { engineId: form.engineId } : {}),
    ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
  };
}

/** A failed call in words: a taken name, refused values, or anything else. Never the server's text. */
export function researchTemplateErrorKey(error: unknown): string {
  if (error instanceof ApiClientError) {
    if (error.code === CONFIG_INVALID_CODE) {
      return RESEARCH_TEMPLATE_ERROR_KEYS.configInvalid;
    }
    if (error.status === STATUS_NOT_FOUND) {
      return RESEARCH_TEMPLATE_ERROR_KEYS.gone;
    }
    if (error.status === STATUS_CONFLICT) {
      return RESEARCH_TEMPLATE_ERROR_KEYS.nameTaken;
    }
    if (error.status === STATUS_BAD_REQUEST) {
      return RESEARCH_TEMPLATE_ERROR_KEYS.invalid;
    }
  }
  return RESEARCH_TEMPLATE_ERROR_KEYS.failed;
}

/** The distinct vendor names across templates, for the vendor-key dialog. */
export function vendorsOf(templates: readonly ResearchProviderTemplate[]): string[] {
  return [...new Set(templates.filter((t) => t.needsKey).map((t) => t.vendor))].sort();
}

const TEMPLATE_TIMEOUT_MIN_MS = 1_000; // invariant(wire): the update route rejects a timeout outside this bound
const TEMPLATE_TIMEOUT_MAX_MS = 60_000; // invariant(wire): the update route rejects a timeout outside this bound
const TEMPLATE_PRIORITY_MAX = 1_000; // invariant(wire): the update route rejects a priority above this
const TEMPLATE_LABEL_MIN = 2; // invariant(wire): the update route rejects a shorter label
const TEMPLATE_LABEL_MAX = 80; // invariant(wire): the update route rejects a longer label

/** The template edit form a template opens with. The config is shown as JSON, folded under Advanced. */
export function toTemplateEditForm(
  detail: ResearchProviderTemplateDetail,
): ResearchTemplateEditForm {
  return {
    label: detail.label,
    description: detail.description ?? '',
    baseUrl: detail.baseUrl,
    timeoutMs: String(detail.timeoutMs),
    defaultPriority: String(detail.defaultPriority),
    costMicroUsdPerCall:
      detail.costMicroUsdPerCall === null ? '' : String(detail.costMicroUsdPerCall),
    deepResearchOnly: detail.deepResearchOnly,
    configJson: JSON.stringify(detail.config, null, 2),
  };
}

function wholeBetween(text: string, min: number, max: number): boolean {
  const value = Number(text.trim());
  return text.trim().length > 0 && Number.isInteger(value) && value >= min && value <= max;
}

/** The i18n key of the first thing wrong with the typed template values, or null when they can be sent. */
export function templateEditValidationKey(form: ResearchTemplateEditForm): string | null {
  const label = form.label.trim();
  if (
    label.length < TEMPLATE_LABEL_MIN ||
    label.length > TEMPLATE_LABEL_MAX ||
    !wholeBetween(form.timeoutMs, TEMPLATE_TIMEOUT_MIN_MS, TEMPLATE_TIMEOUT_MAX_MS) ||
    !wholeBetween(form.defaultPriority, 0, TEMPLATE_PRIORITY_MAX) ||
    (form.costMicroUsdPerCall.trim().length > 0 &&
      !wholeBetween(form.costMicroUsdPerCall, 0, Number.MAX_SAFE_INTEGER))
  ) {
    return RESEARCH_TEMPLATE_ERROR_KEYS.templateFields;
  }
  return mappingJsonError(form.configJson.length === 0 ? '{}' : form.configJson);
}

/** Only what the admin changed against the template as it was read. A field left alone is never sent. */
export function buildTemplateUpdate(
  original: ResearchProviderTemplateDetail,
  form: ResearchTemplateEditForm,
): UpdateResearchTemplateRequest {
  const body: UpdateResearchTemplateRequest = {};
  const before = toTemplateEditForm(original);
  if (form.label.trim() !== before.label) {
    body.label = form.label.trim();
  }
  if (form.description.trim() !== before.description) {
    body.description = form.description.trim().length === 0 ? null : form.description.trim();
  }
  if (form.baseUrl.trim() !== before.baseUrl) {
    body.baseUrl = form.baseUrl.trim();
  }
  if (form.timeoutMs.trim() !== before.timeoutMs) {
    body.timeoutMs = Number(form.timeoutMs.trim());
  }
  if (form.defaultPriority.trim() !== before.defaultPriority) {
    body.defaultPriority = Number(form.defaultPriority.trim());
  }
  if (form.costMicroUsdPerCall.trim() !== before.costMicroUsdPerCall) {
    body.costMicroUsdPerCall =
      form.costMicroUsdPerCall.trim().length === 0 ? null : Number(form.costMicroUsdPerCall.trim());
  }
  if (form.deepResearchOnly !== before.deepResearchOnly) {
    body.deepResearchOnly = form.deepResearchOnly;
  }
  if (form.configJson.trim() !== before.configJson.trim()) {
    body.config = JSON.parse(form.configJson) as Record<string, unknown>;
  }
  return body;
}
