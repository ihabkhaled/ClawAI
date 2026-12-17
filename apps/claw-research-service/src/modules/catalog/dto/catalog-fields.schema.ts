import { z } from 'zod';

import {
  ResearchOwnershipLabel,
  ResearchProbeVerdict,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../generated/prisma';
import {
  CATALOG_COUNTRY_CODE_PATTERN,
  CATALOG_LANGUAGE_CODE_PATTERN,
  CATALOG_MAX_COUNTRIES,
  CATALOG_MAX_LANGUAGES,
  CATALOG_NAME_MAX_LENGTH,
  CATALOG_OWNERSHIP_SOURCE_MAX_LENGTH,
  CATALOG_URL_MAX_LENGTH,
} from '../constants/catalog.constants';
import { normalizeCatalogDomain } from '../utilities/catalog-domain.utility';

export const catalogDomainSchema = z
  .string()
  .trim()
  .min(3)
  .max(260)
  .transform((value) => normalizeCatalogDomain(value))
  .refine((value): value is string => value !== null, {
    message: 'Not a usable domain (example.com)',
  });

export const catalogCountriesSchema = z
  .array(z.string().trim().toUpperCase().regex(CATALOG_COUNTRY_CODE_PATTERN))
  .max(CATALOG_MAX_COUNTRIES)
  .transform((list) => [...new Set(list)]);

export const catalogLanguagesSchema = z
  .array(z.string().trim().toLowerCase().regex(CATALOG_LANGUAGE_CODE_PATTERN))
  .max(CATALOG_MAX_LANGUAGES)
  .transform((list) => [...new Set(list)]);

/** An address the readers may be asked to fetch: http(s) only, no credentials. */
export const catalogHttpUrlSchema = z
  .string()
  .trim()
  .max(CATALOG_URL_MAX_LENGTH)
  .refine(
    (value) => {
      try {
        const url = new URL(value);
        return (
          (url.protocol === 'https:' || url.protocol === 'http:') &&
          url.username === '' &&
          url.password === ''
        );
      } catch {
        return false;
      }
    },
    { message: 'Not an http(s) address' },
  );

export const catalogNameSchema = z.string().trim().min(1).max(CATALOG_NAME_MAX_LENGTH);
export const catalogOwnershipSourceSchema = z
  .string()
  .trim()
  .min(1)
  .max(CATALOG_OWNERSHIP_SOURCE_MAX_LENGTH);
export const catalogSourceTypeSchema = z.nativeEnum(ResearchSourceType);
export const catalogOwnershipLabelSchema = z.nativeEnum(ResearchOwnershipLabel);
export const catalogVerdictSchema = z.nativeEnum(ResearchProbeVerdict);
export const catalogRouteSchema = z.nativeEnum(ResearchReadRoute);
