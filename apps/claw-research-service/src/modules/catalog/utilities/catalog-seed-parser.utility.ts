import { ResearchSourceType } from '../../../generated/prisma';
import {
  CATALOG_COUNTRY_CODE_PATTERN,
  CATALOG_LANGUAGE_CODE_PATTERN,
  CATALOG_SEED_FIELD_SEPARATOR,
  CATALOG_SEED_LIST_SEPARATOR,
} from '../constants/catalog.constants';
import type { CatalogSeedRow } from '../types/catalog.types';
import { normalizeCatalogDomain } from './catalog-domain.utility';

function splitList(value: string): string[] {
  return value
    .split(CATALOG_SEED_LIST_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function parseLine(line: string): CatalogSeedRow[] {
  const fields = line.split(CATALOG_SEED_FIELD_SEPARATOR);
  const [countryField, languageField, typeField, domainField] = fields;
  if (fields.length !== 4 || typeField === undefined || domainField === undefined) {
    throw new Error(`Catalogue seed line needs 4 fields: ${line.slice(0, 80)}`);
  }
  const sourceType = Object.values(ResearchSourceType).find((value) => value === typeField);
  const countries = splitList(countryField ?? '');
  const languages = splitList(languageField ?? '');
  if (sourceType === undefined) {
    throw new Error(`Catalogue seed line has an unknown type "${typeField}"`);
  }
  if (!countries.every((code) => CATALOG_COUNTRY_CODE_PATTERN.test(code))) {
    throw new Error(`Catalogue seed line has a bad country code: ${countries.join(',')}`);
  }
  if (!languages.every((code) => CATALOG_LANGUAGE_CODE_PATTERN.test(code))) {
    throw new Error(`Catalogue seed line has a bad language code: ${languages.join(',')}`);
  }
  return splitList(domainField).map((raw) => {
    const domain = normalizeCatalogDomain(raw);
    if (domain === null) {
      throw new Error(`Catalogue seed line has a bad domain "${raw}"`);
    }
    return { domain, sourceType, countries, languages };
  });
}

function union(left: string[], right: string[]): string[] {
  return [...new Set([...left, ...right])];
}

/**
 * Seed lines to one row per domain. A domain on several lines (a site of several countries) keeps the type of its
 * first line and the union of every line's countries and languages. A malformed line throws: a seed typo must
 * fail the test, never reach the database.
 */
export function parseCatalogSeedLines(lines: readonly string[]): CatalogSeedRow[] {
  const byDomain = new Map<string, CatalogSeedRow>();
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith('#')) {
      continue;
    }
    for (const row of parseLine(line)) {
      const known = byDomain.get(row.domain);
      byDomain.set(
        row.domain,
        known === undefined
          ? row
          : {
              ...known,
              countries: union(known.countries, row.countries),
              languages: union(known.languages, row.languages),
            },
      );
    }
  }
  return [...byDomain.values()];
}
