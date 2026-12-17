import { z } from 'zod';
import { researchModeSchema } from './create-message.dto';

/**
 * Optional research fields that every chat DTO should spread so that the
 * research dropdown behaves identically across every surface
 * (compare, consensus, escalation, …).
 *
 * `researchMode` may be DEEP_RESEARCH on every surface (ADR-307): the surface starts ONE job for the send and asks its
 * models from that job's sources when they are ready. The consent, price and request id ride in `deepResearchFields`.
 */
export const researchFields = {
  researchMode: researchModeSchema.optional(),
  researchProviderId: z.string().max(64, 'Research provider id too long').optional(),
};
