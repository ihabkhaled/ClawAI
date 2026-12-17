import { describe, expect, it } from 'vitest';

import { RESEARCH_CATALOG_EMPTY_FORM } from '@/constants/research-catalog.constants';
import { Locale } from '@/enums/locale.enum';
import { ResearchCatalogFormError } from '@/enums/research-catalog-form-error.enum';
import { ResearchCatalogOwnershipLabel } from '@/enums/research-catalog-ownership-label.enum';
import { researchCatalogTranslations } from '@/lib/i18n/locales/research-catalog';
import {
  fillResearchCatalogText,
  researchCatalogFormToCreate,
  researchCatalogFormToUpdate,
  splitResearchCatalogCodes,
  validateResearchCatalogForm,
} from '@/utilities/research-catalog.utility';

const form = { ...RESEARCH_CATALOG_EMPTY_FORM, domain: 'Example.com' };

describe('research catalogue utility', () => {
  it('fills placeholders and leaves unknown ones as written', () => {
    expect(
      fillResearchCatalogText('{domain}: {verdict} {x}', { domain: 'a.com', verdict: 'ok' }),
    ).toBe('a.com: ok {x}');
  });

  it('splits codes, drops blanks and duplicates, and folds case', () => {
    expect(splitResearchCatalogCodes('eg, SA ,, eg')).toEqual(['EG', 'SA']);
    expect(splitResearchCatalogCodes('AR, En', true)).toEqual(['ar', 'en']);
  });

  it('refuses a bad domain and a label without its source', () => {
    expect(validateResearchCatalogForm({ ...form, domain: 'nope' }, false)).toBe(
      ResearchCatalogFormError.DOMAIN_REQUIRED,
    );
    expect(validateResearchCatalogForm({ ...form, domain: 'nope' }, true)).toBeNull();
    const labelled = { ...form, ownershipLabel: ResearchCatalogOwnershipLabel.STATE };
    expect(validateResearchCatalogForm(labelled, false)).toBe(
      ResearchCatalogFormError.LABEL_NEEDS_SOURCE,
    );
    expect(
      validateResearchCatalogForm({ ...labelled, ownershipSource: 'a public list' }, false),
    ).toBeNull();
  });

  it('builds a create body with a lower-case domain and no source for an unlabelled site', () => {
    const body = researchCatalogFormToCreate({
      ...form,
      countries: 'eg',
      ownershipSource: 'left over',
      feedUrl: ' ',
    });
    expect(body.domain).toBe('example.com');
    expect(body.countries).toEqual(['EG']);
    expect(body.ownershipSource).toBeNull();
    expect(body.feedUrl).toBeNull();
    expect('name' in body).toBe(false);
  });

  it('builds an update body without the domain', () => {
    const body = researchCatalogFormToUpdate({ ...form, name: ' Example ', enabled: false });
    expect(body.name).toBe('Example');
    expect(body.enabled).toBe(false);
    expect('domain' in body).toBe(false);
  });

  it('has the same keys in all 13 languages', () => {
    const shape = (value: unknown): string[] =>
      Object.entries(value as Record<string, unknown>).flatMap(([key, inner]) =>
        typeof inner === 'object' && inner !== null
          ? shape(inner).map((sub) => `${key}.${sub}`)
          : [key],
      );
    const english = shape(researchCatalogTranslations[Locale.EN]).sort();
    for (const locale of Object.values(Locale)) {
      expect(shape(researchCatalogTranslations[locale]).sort()).toEqual(english);
      expect(researchCatalogTranslations[locale].title.length).toBeGreaterThan(0);
    }
  });
});
