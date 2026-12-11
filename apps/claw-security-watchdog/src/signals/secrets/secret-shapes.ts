/**
 * The key shapes ClawAI holds, and how to spot them in text (ADR-283). Every quantifier is bounded,
 * so a hostile line costs linear time. Nothing here ever returns the matched text.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

export interface SecretShape {
  id: string;
  /** Used in a sentence: "A GitHub token appeared in ...". */
  label: string;
  pattern: RegExp;
}

export const SECRET_SHAPES: readonly SecretShape[] = [
  {
    id: 'clawai-ops-token',
    label: 'ClawAI ops token',
    pattern: /(?<![A-Za-z0-9])claw_ops_[A-Za-z0-9_-]{32,128}/g,
  },
  {
    id: 'clawai-runner-token',
    label: 'ClawAI runner token',
    pattern: /(?<![A-Za-z0-9])clwr_[A-Za-z0-9_-]{32,128}/g,
  },
  {
    id: 'anthropic-api-key',
    label: 'Anthropic API key',
    pattern: /(?<![A-Za-z0-9])sk-ant-[A-Za-z0-9_-]{32,256}/g,
  },
  {
    id: 'openai-api-key',
    label: 'OpenAI API key',
    pattern: /(?<![A-Za-z0-9-])sk-(?:proj-[A-Za-z0-9_-]{32,256}|[A-Za-z0-9]{40,64})/g,
  },
  {
    id: 'google-api-key',
    label: 'Google API key',
    pattern: /(?<![A-Za-z0-9])AIza[A-Za-z0-9_-]{35}/g,
  },
  {
    id: 'github-token',
    label: 'GitHub token',
    pattern: /(?<![A-Za-z0-9])(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{60,255})/g,
  },
  {
    id: 'aws-access-key',
    label: 'AWS access key',
    pattern: /(?<![A-Za-z0-9])AKIA[0-9A-Z]{16}(?![0-9A-Z])/g,
  },
  {
    id: 'slack-token',
    label: 'Slack token',
    pattern: /(?<![A-Za-z0-9])xox[abprs]-[0-9]{6,20}-[A-Za-z0-9-]{10,200}/g,
  },
  {
    id: 'private-key',
    label: 'private key',
    pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/g,
  },
];

/** Our own sign-in token: recognised only when our signing secret made it. */
export const SESSION_TOKEN_SHAPE = {
  id: 'clawai-session-token',
  label: 'live ClawAI sign-in token',
};
/** The literal value of a server secret this service was started with. */
export const SERVER_SECRET_SHAPE = { id: 'clawai-server-secret', label: 'ClawAI server secret' };

const PREFILTER =
  /claw_ops_|clwr_|sk-|AIza|gh[pousr]_|github_pat_|AKIA|xox[abprs]-|PRIVATE KEY-----/;
const JWT = /eyJ[A-Za-z0-9_-]{5,2048}\.eyJ[A-Za-z0-9_-]{2,4096}\.[A-Za-z0-9_-]{43}/g;

export interface KnownSecrets {
  /** The secret our access tokens are signed with; null when not configured. */
  signingSecret: string | null;
  /** Server secrets compared literally. */
  literals: readonly string[];
}

export interface SecretMatch {
  id: string;
  label: string;
  /** true = provably ours (a literal server secret, or a token our secret signed). */
  verified: boolean;
}

function signedByUs(token: string, signingSecret: string): boolean {
  const cut = token.lastIndexOf('.');
  const expected = createHmac('sha256', signingSecret).update(token.slice(0, cut)).digest();
  const given = Buffer.from(token.slice(cut + 1), 'base64url');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Which of our secret shapes `text` holds, each at most once. */
export function findSecretShapes(text: string, known: KnownSecrets): SecretMatch[] {
  const found: SecretMatch[] = [];
  if (known.literals.some((secret) => text.includes(secret))) {
    found.push({ ...SERVER_SECRET_SHAPE, verified: true });
  }
  const { signingSecret } = known;
  if (signingSecret !== null && text.includes('eyJ')) {
    const tokens = text.match(JWT) ?? [];
    if (tokens.some((token) => signedByUs(token, signingSecret))) {
      found.push({ ...SESSION_TOKEN_SHAPE, verified: true });
    }
  }
  if (!PREFILTER.test(text)) return found;
  for (const shape of SECRET_SHAPES) {
    shape.pattern.lastIndex = 0;
    if (shape.pattern.test(text)) {
      found.push({ id: shape.id, label: shape.label, verified: false });
    }
  }
  return found;
}

/** `text` with every shape replaced, for anything that is stored or shown. */
export function maskSecretShapes(text: string, replacement: string): string {
  if (!PREFILTER.test(text)) return text;
  return SECRET_SHAPES.reduce((masked, shape) => masked.replace(shape.pattern, replacement), text);
}
