import { RESEARCH_CATALOG_EMPTY_FORM } from '@/constants/research-catalog.constants';
import { ResearchCatalogFormError } from '@/enums/research-catalog-form-error.enum';
import { ResearchCatalogOwnershipLabel } from '@/enums/research-catalog-ownership-label.enum';
import type { ResearchCatalogTranslation } from '@/types/research-catalog-i18n.types';
import type {
  CreateResearchCatalogSourceRequest,
  ResearchCatalogFormValues,
  ResearchCatalogSource,
  ResearchCatalogTextParams,
  UpdateResearchCatalogSourceRequest,
} from '@/types/research-catalog.types';

/** Replaces `{name}` placeholders; a placeholder without a value stays as written. */
export function fillResearchCatalogText(text: string, params: ResearchCatalogTextParams): string {
  return text.replaceAll(/\{(\w+)\}/g, (whole, name: string) => {
    const value = Object.prototype.hasOwnProperty.call(params, name) ? params[name] : undefined;
    return value === undefined ? whole : String(value);
  });
}

/** "eg, SA ,," becomes `['EG', 'SA']`; `lower` keeps language codes lower-case. */
export function splitResearchCatalogCodes(text: string, lower = false): string[] {
  const parts = text
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .map((part) => (lower ? part.toLowerCase() : part.toUpperCase()));
  return [...new Set(parts)];
}

export function researchCatalogSourceToForm(
  source: ResearchCatalogSource,
): ResearchCatalogFormValues {
  return {
    domain: source.domain,
    name: source.name,
    sourceType: source.sourceType,
    countries: source.countries.join(', '),
    languages: source.languages.join(', '),
    ownershipLabel: source.ownershipLabel,
    ownershipSource: source.ownershipSource ?? '',
    feedUrl: source.feedUrl ?? '',
    enabled: source.enabled,
  };
}

export function emptyResearchCatalogForm(): ResearchCatalogFormValues {
  return { ...RESEARCH_CATALOG_EMPTY_FORM };
}

/** The first problem found in the form, or null. The server checks again. */
export function validateResearchCatalogForm(
  values: ResearchCatalogFormValues,
  isEditing: boolean,
): ResearchCatalogFormError | null {
  if (!isEditing && !/^[a-z0-9.-]+\.[a-z0-9-]{2,}$/i.test(values.domain.trim())) {
    return ResearchCatalogFormError.DOMAIN_REQUIRED;
  }
  const hasLabel = values.ownershipLabel !== ResearchCatalogOwnershipLabel.UNKNOWN;
  if (hasLabel && values.ownershipSource.trim() === '') {
    return ResearchCatalogFormError.LABEL_NEEDS_SOURCE;
  }
  return null;
}

type EditableFields = Omit<UpdateResearchCatalogSourceRequest, never>;

function editableFields(values: ResearchCatalogFormValues): EditableFields {
  const hasLabel = values.ownershipLabel !== ResearchCatalogOwnershipLabel.UNKNOWN;
  return {
    sourceType: values.sourceType,
    countries: splitResearchCatalogCodes(values.countries),
    languages: splitResearchCatalogCodes(values.languages, true),
    ownershipLabel: values.ownershipLabel,
    ownershipSource: hasLabel ? values.ownershipSource.trim() : null,
    feedUrl: values.feedUrl.trim() === '' ? null : values.feedUrl.trim(),
    enabled: values.enabled,
  };
}

export function researchCatalogFormToCreate(
  values: ResearchCatalogFormValues,
): CreateResearchCatalogSourceRequest {
  const fields = editableFields(values);
  const name = values.name.trim();
  return {
    domain: values.domain.trim().toLowerCase(),
    ...(name === '' ? {} : { name }),
    sourceType: values.sourceType,
    countries: fields.countries ?? [],
    languages: fields.languages ?? [],
    ownershipLabel: values.ownershipLabel,
    ownershipSource: fields.ownershipSource ?? null,
    feedUrl: fields.feedUrl ?? null,
    enabled: values.enabled,
  };
}

export function researchCatalogFormToUpdate(
  values: ResearchCatalogFormValues,
): UpdateResearchCatalogSourceRequest {
  const name = values.name.trim();
  return { ...editableFields(values), ...(name === '' ? {} : { name }) };
}

/** The line shown in the dialog for a failure. */
export function researchCatalogFormErrorText(
  text: ResearchCatalogTranslation,
  error: ResearchCatalogFormError,
): string {
  switch (error) {
    case ResearchCatalogFormError.DOMAIN_REQUIRED:
      return text.form.domainRequired;
    case ResearchCatalogFormError.LABEL_NEEDS_SOURCE:
      return text.form.labelNeedsSource;
    default:
      return text.saveFailed;
  }
}
