import { ApiClientError } from '@/services/shared/api-client';
import type {
  CreateFromTemplateRequest,
  ResearchProviderTemplate,
  ResearchProviderTemplateForm,
} from '@/types/research-provider-template.types';

const STATUS_BAD_REQUEST = 400; // invariant(wire): HTTP status of a refused body
const STATUS_CONFLICT = 409; // invariant(wire): HTTP status of a taken name

export const RESEARCH_TEMPLATE_ERROR_KEYS = {
  nameTaken: 'researchProviderTemplates.errors.nameTaken',
  invalid: 'researchProviderTemplates.errors.invalid',
  failed: 'researchProviderTemplates.errors.failed',
  mappingJson: 'researchProviderTemplates.errors.mappingJson',
} as const;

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
