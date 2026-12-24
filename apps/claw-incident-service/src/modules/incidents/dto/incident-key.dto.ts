import { z } from 'zod';

import {
  ED25519_SIGNATURE_PATTERN,
  INCIDENT_CHALLENGE_PATTERN,
  INCIDENT_KEY_ID_PATTERN,
} from '../constants/incident-signature.constants';
import { isEd25519PublicKey } from '../utilities/incident-signature.utility';

const publicKeySchema = z.string().refine(isEd25519PublicKey, { message: 'Not an Ed25519 key' });

/** `POST /incidents/keys`. `signature` is the new key's own signature over `buildRegisterSigningText`. */
export const registerIncidentKeySchema = z.strictObject({
  challenge: z.string().regex(INCIDENT_CHALLENGE_PATTERN),
  installationId: z.uuid(),
  publicKey: publicKeySchema,
  signature: z.string().regex(ED25519_SIGNATURE_PATTERN),
});

/** `POST /incidents/keys/:id/rotate`. Both keys sign `buildRotateSigningText`. */
export const rotateIncidentKeySchema = z.strictObject({
  challenge: z.string().regex(INCIDENT_CHALLENGE_PATTERN),
  newPublicKey: publicKeySchema,
  oldKeySignature: z.string().regex(ED25519_SIGNATURE_PATTERN),
  newKeySignature: z.string().regex(ED25519_SIGNATURE_PATTERN),
});

export const incidentKeyIdParamSchema = z.string().regex(INCIDENT_KEY_ID_PATTERN);

export type RegisterIncidentKeyDto = z.infer<typeof registerIncidentKeySchema>;
export type RotateIncidentKeyDto = z.infer<typeof rotateIncidentKeySchema>;
