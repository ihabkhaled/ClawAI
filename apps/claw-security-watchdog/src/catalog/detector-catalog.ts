/**
 * One plain-words entry per `rawEvidence.kind`. A kind added to `explorer/verdict.constants.ts`
 * needs an entry here, then the document regenerated (see `catalog-markdown.ts`).
 */
import { CERTIFICATE_DETECTORS } from './certificate-detectors';
import { DATABASE_DETECTORS } from './database-detectors';
import { HOST_AUTH_DETECTORS } from './host-auth-detectors';
import { MCP_DETECTORS } from './mcp-detectors';
import { NETWORK_DETECTORS } from './network-detectors';
import { OPERATIONS_DETECTORS } from './operations-detectors';
import { SERVER_DETECTORS } from './server-detectors';
import { SIGNAL_DETECTORS } from './signal-detectors';
import { WEB_DETECTORS } from './web-detectors';
import type { DetectorCatalogEntry, DetectorGuidance } from './detector-catalog.types';

export const DETECTOR_CATALOG: Readonly<Record<string, DetectorCatalogEntry>> = {
  ...WEB_DETECTORS,
  ...HOST_AUTH_DETECTORS,
  ...SERVER_DETECTORS,
  ...DATABASE_DETECTORS,
  ...NETWORK_DETECTORS,
  ...MCP_DETECTORS,
  ...CERTIFICATE_DETECTORS,
  ...SIGNAL_DETECTORS,
  ...OPERATIONS_DETECTORS,
};

/** The guidance for a kind; a joined `a+b` kind takes the first part that has an entry. */
export function getDetectorGuidance(kind: string | null | undefined): DetectorGuidance | null {
  const known = (kind ?? '').split('+').find((part) => Object.hasOwn(DETECTOR_CATALOG, part));
  if (known === undefined) return null;
  // eslint-disable-next-line security/detect-object-injection -- `known` passed the own-key check.
  const entry = DETECTOR_CATALOG[known];
  if (entry === undefined) return null;
  const { title, meaning, falsePositives, check, escalate } = entry;
  return { title, meaning, falsePositives, check, escalate };
}
