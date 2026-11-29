import { z } from 'zod';

import {
  SAML_FINGERPRINT_INPUT_MAX_LENGTH,
  SAML_FINGERPRINT_PATTERN,
} from '../constants/saml.constants';
import { normalizeFingerprint } from '../utilities/saml-fingerprint.utility';

/** Any common spelling (colons, spaces, capitals), stored as 64 lower-case hex characters. */
const fingerprintSchema = z
  .string()
  .max(SAML_FINGERPRINT_INPUT_MAX_LENGTH)
  .transform((value) => normalizeFingerprint(value))
  .pipe(z.string().regex(SAML_FINGERPRINT_PATTERN));

export const samlCallbackSchema = z.object({
  organizationSlug: z.string().min(1).max(60),
  SAMLResponse: z
    .string()
    .min(1)
    .max(1024 * 1024), // 1 MB cap
});

export type SamlCallbackDto = z.infer<typeof samlCallbackSchema>;

export const setOrgSsoMetadataSchema = z.object({
  expectedIssuer: z.string().min(1).max(500),
  // Sign-in is refused until at least one is saved (fail closed).
  acceptedFingerprintsSha256: z.array(fingerprintSchema).max(10).optional(),
});

export type SetOrgSsoMetadataDto = z.infer<typeof setOrgSsoMetadataSchema>;
