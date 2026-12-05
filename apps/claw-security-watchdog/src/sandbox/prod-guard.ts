import type { ReproductionTarget, RunnableReproductionTarget } from './types';

/**
 * Host/substring fragments that identify this service's OWN real production
 * environment. Extend this list as production grows new hostnames or
 * domains — never remove or weaken the check it backs (see
 * `assessProductionRisk` below for why).
 */
export const KNOWN_PRODUCTION_HOST_FRAGMENTS: readonly string[] = [
  'clawai',
  'claw.ai',
  '.prod.',
  'prod.claw',
];

/**
 * Value shapes that look like a real, live secret rather than a disposable
 * sandbox credential. Mirrors the shapes this repo already treats as
 * secret-shaped elsewhere (API keys, tokens, connection strings with
 * embedded credentials, PEM key material).
 */
const SECRET_SHAPED_VALUE_PATTERNS: readonly RegExp[] = [
  /^sk-[a-zA-Z0-9_-]{10,}/, // OpenAI/Anthropic-style API key
  /^ghp_[a-zA-Z0-9]{20,}/, // GitHub personal access token
  /^gh[oprsu]_[a-zA-Z0-9]{20,}/, // other GitHub token kinds
  /^AKIA[0-9A-Z]{12,}/, // AWS access key id
  /^xox[baprs]-[a-zA-Z0-9-]{10,}/, // Slack token
  /^AIza[0-9A-Za-z\-_]{20,}/, // Google API key
  /^(postgres(ql)?|mongodb(\+srv)?|redis|amqps?):\/\/[^:/\s]+:[^@/\s]+@/i, // live connection string with embedded creds
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, // PEM private key material
];

export interface ProductionRiskAssessment {
  isProductionLike: boolean;
  /** Why it was flagged; present only when `isProductionLike` is true. */
  reason?: string;
}

function isPublicIpv4(host: string): boolean {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!match) {
    return false;
  }
  const octets = [match[1], match[2], match[3], match[4]].map(Number);
  if (octets.some((octet) => !Number.isInteger(octet) || octet > 255)) {
    return false;
  }
  const [a, b] = octets as [number, number, number, number];
  if (a === 10) return false; // RFC1918 private
  if (a === 127) return false; // loopback
  if (a === 172 && b >= 16 && b <= 31) return false; // RFC1918 private
  if (a === 192 && b === 168) return false; // RFC1918 private
  if (a === 169 && b === 254) return false; // link-local
  if (a === 0) return false;
  return true;
}

function hostLooksLikeProduction(host: string): string | null {
  const normalized = host.trim().toLowerCase();
  if (!normalized || normalized === 'localhost') {
    return null;
  }
  const matchedFragment = KNOWN_PRODUCTION_HOST_FRAGMENTS.find((fragment) =>
    normalized.includes(fragment),
  );
  if (matchedFragment) {
    return `host "${host}" matches known production fragment "${matchedFragment}"`;
  }
  if (isPublicIpv4(normalized)) {
    return `host "${host}" is a public IP address — a sandbox target should only ever name localhost or a private range it controls`;
  }
  return null;
}

function imageLooksLikeProduction(image: string): string | null {
  const normalized = image.trim().toLowerCase();
  const matchedFragment = KNOWN_PRODUCTION_HOST_FRAGMENTS.find((fragment) =>
    normalized.includes(fragment),
  );
  if (!matchedFragment) {
    return null;
  }
  // A sandbox image named after our own prod fragments (e.g. a registry path
  // under the real prod account) is exactly the mistake this guard exists to
  // catch — booting "the real thing" instead of a throwaway clone. Allow it
  // only when "sandbox" appears as its own name/tag segment — a plain
  // substring check would be fooled by things like the "latest" tag
  // ("latest" contains "test"), so split on separators first.
  const segments = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  if (segments.includes('sandbox')) {
    return null;
  }
  return `sandboxImage "${image}" matches known production fragment "${matchedFragment}"`;
}

function envLooksLikeRealSecret(env: Record<string, string>): string | null {
  for (const [key, value] of Object.entries(env)) {
    if (SECRET_SHAPED_VALUE_PATTERNS.some((pattern) => pattern.test(value))) {
      return `sandboxEnv["${key}"] is shaped like a real, live secret, not a disposable test credential`;
    }
  }
  return null;
}

/**
 * Hard safety rule: a `ReproductionTarget` that would require touching
 * anything resembling real production — hostnames/IPs matching known prod
 * values, a sandbox image that is secretly the real prod image, or real
 * secret-shaped env vars — is refused outright, never run.
 *
 * This subsystem exists specifically so a suspected exploit can be confirmed
 * or ruled out WITHOUT ever risking the real system it targeted. A false
 * negative here (missing a prod-like target) is far worse than a false
 * positive (over-refusing a target that was actually safe), so every check
 * below is deliberately conservative. Callers should treat a refusal the
 * same as "inconclusive, escalate to a human" — never retry around it.
 */
export function assessProductionRisk(target: ReproductionTarget): ProductionRiskAssessment {
  if (target.kind === 'not-reproducible') {
    return { isProductionLike: false };
  }

  const runnable: RunnableReproductionTarget = target;
  const host = runnable.kind === 'http-replay' ? runnable.request.host : runnable.host;

  const hostReason = hostLooksLikeProduction(host);
  if (hostReason) {
    return { isProductionLike: true, reason: hostReason };
  }

  const imageReason = imageLooksLikeProduction(runnable.sandboxImage);
  if (imageReason) {
    return { isProductionLike: true, reason: imageReason };
  }

  const envReason = envLooksLikeRealSecret(runnable.sandboxEnv);
  if (envReason) {
    return { isProductionLike: true, reason: envReason };
  }

  return { isProductionLike: false };
}
