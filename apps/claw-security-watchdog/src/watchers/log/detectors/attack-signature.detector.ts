import { NO_CONTENT_OUTCOMES, type AttackOutcome } from '../../../outcome/attack-outcome.constants';
import { storedPath, toHttpEvidence } from '../../../outcome/http-evidence';
import {
  asksForServerFile,
  findSignatureMatches,
  requestTexts,
} from '../signatures/match-signatures';
import { probeFamilyOf } from '../signatures/probe-family';
import { scannerNameOf } from '../signatures/scanner-agents';
import { SIGNATURE_FAMILIES } from '../signatures/signature-families.constants';
import type { AttackCategory, SignatureMatch } from '../signatures/signature.types';
import type { DetectorFinding, ParsedNginxAccessLine } from '../types';

export type { AttackCategory, RequestPart, SignatureMatch } from '../signatures/signature.types';

function familyNames(categories: readonly AttackCategory[]): string {
  return categories
    .map((category) => SIGNATURE_FAMILIES.find((family) => family.category === category)?.name)
    .join(' + ');
}

/** A weak pattern outside the path is likely ordinary text, so it cannot help confirm a threat. */
function countedCategories(matches: readonly SignatureMatch[]): number {
  const counted = matches.filter((match) => !match.weak || match.part === 'path');
  return new Set(counted.map((match) => match.category)).size;
}

/**
 * Whether the address should be remembered as an attacker, so that its next sign-in or admin request is
 * critical. A weak match, or text that only sat in the query of an answered request, is too often a
 * person searching: it is reported, but it does not follow them around.
 */
export function marksSource(finding: DetectorFinding): boolean {
  if (finding.severity === 'confirmed-threat') return true;
  const { matches } = finding.evidence as { matches: readonly SignatureMatch[] };
  const strong = matches.filter((match) => !match.weak);
  // nginx refuses at the edge only what its scanner rules name.
  if (finding.outcome === 'refused-at-edge') return strong.length > 0;
  return strong.some((match) => match.part === 'path');
}

function outcomeSentence(outcome: AttackOutcome, served: boolean): string {
  if (served) return 'attempt was SERVED';
  const sentences: Readonly<Record<AttackOutcome, string>> = {
    'refused-at-edge': 'attempt refused at the edge',
    'rate-limited': 'attempt rate-limited',
    refused: 'attempt refused',
    'not-found': 'attempt found nothing',
    redirected: 'attempt redirected',
    served: 'attempt reached the application, needs review',
    'server-error': 'attempt made the server fail',
    unknown: 'attempt with an unknown outcome',
  };
  // eslint-disable-next-line security/detect-object-injection -- `outcome` is a closed union.
  return sentences[outcome];
}

/**
 * Scans one access-log line for known attack signatures and says what the server answered.
 * The families are in `../signatures/`; request bodies are not logged, so they are never seen.
 *
 * - `attack-served` (confirmed-threat): a traversal or system-file request that got content back.
 * - Anything that got no content: 'suspicious', however many categories matched.
 * - Otherwise two or more categories are 'confirmed-threat', one is 'suspicious'. A weak SQL/XSS
 *   pattern found only in the query, referer or user agent does not count toward the two.
 *
 * The evidence also names the scanning tool (`scanner`) and the known probe set (`probeFamily`) when
 * recognised. Neither changes the severity.
 */
export function detectAttackSignatures(line: ParsedNginxAccessLine): DetectorFinding | null {
  const texts = requestTexts(line);
  const matches = findSignatureMatches(texts);
  if (matches.length === 0) return null;

  const categories = [...new Set(matches.map((match) => match.category))];
  const evidence = toHttpEvidence(line);
  const { outcome } = evidence;
  const served = outcome === 'served' && asksForServerFile(matches, texts);
  const refused = NO_CONTENT_OUTCOMES.includes(outcome);
  const confirmed = served || (!refused && countedCategories(matches) >= 2);
  const scanner = scannerNameOf(line.userAgent);
  const probeFamily = probeFamilyOf(line.path);

  const answer =
    evidence.status === null
      ? 'status unreadable'
      : `${evidence.status}, ${evidence.bytesSent ?? '?'} bytes`;
  return {
    severity: confirmed ? 'confirmed-threat' : 'suspicious',
    kind: served ? 'attack-served' : 'attack-signature',
    outcome,
    source: line.remoteAddr,
    summary: `${familyNames(categories)} ${outcomeSentence(outcome, served)} (${answer}): "${evidence.method} ${storedPath(line.path)}"`,
    evidence: {
      ...evidence,
      categories,
      matches,
      ...(scanner === null ? {} : { scanner }),
      ...(probeFamily === null ? {} : { probeFamily }),
    },
  };
}
