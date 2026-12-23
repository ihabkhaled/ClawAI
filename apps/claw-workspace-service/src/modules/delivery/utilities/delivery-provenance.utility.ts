import { FileOrigin, type FileProvenance } from '@claw/shared-types';
import { z } from 'zod';

// A Drive property holds 124 bytes with its name, so a longer platform name is left out; the origin stays.
const provenanceSchema = z.object({
  origin: z.enum(FileOrigin),
  platform: z
    .string()
    .regex(/^[\w .-]{1,64}$/)
    .optional()
    .catch(undefined),
});

/** Where the file came from. None recorded is an ordinary file; one that cannot be read counts as platform media. */
export function readDeliveryProvenance(value: unknown): FileProvenance {
  if (value === null || value === undefined) return { origin: FileOrigin.UPLOAD };
  const parsed = provenanceSchema.safeParse(value);
  if (!parsed.success) return { origin: FileOrigin.PLATFORM };
  const { origin, platform } = parsed.data;
  return { origin, ...(platform === undefined ? {} : { platform }) };
}

export function isPlatformMedia(provenance: FileProvenance): boolean {
  return provenance.origin === FileOrigin.PLATFORM;
}
