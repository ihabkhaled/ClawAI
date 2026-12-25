import { z } from 'zod';

/**
 * A verbatim copy of what the coding-agent extension parses from
 * `GET agent/organizations/policy/effective`, so a change on this side that
 * the client would reject fails a test here instead of in a member's editor.
 *
 * Sources (apps/claw-coding-agent):
 *  - src/backend/contracts.ts            `organizationPolicySchema` (transport, strict)
 *  - src/core/policy-v2.ts               `policyRuleSchema`, `organizationPolicySchema`
 *  - src/core/organization-trust.ts      `organizationTrustSchema`
 *  - src/core/mcp/mcp-server-policy.ts   `mcpServerPolicySchema`
 *  - src/core/plugin-marketplace-policy.ts  `marketplaceAllowlistSchema`, `readOrganizationMarketplaceAllowlist`
 *  - src/core/plugin-marketplace.ts      `marketplaceLocation`, `normalizeMarketplace`, `marketplaceAllowed`
 *  - src/core/plugin-git-marketplace.ts  `gitMarketplaceLocation`, `validRef`
 *  - src/core/plugin-git-marketplace.constants.ts  `GIT_REF_PATTERN`
 *  - src/core/trim-characters.ts         `trimTrailing`
 *
 * Update this file only by copying from those sources again.
 */
export const extensionTransportSchema = z
  .object({
    allowedTools: z.array(z.string().max(200)).max(256),
    allowedModels: z.array(z.string().max(200)).max(1_000),
    maximumRisk: z.enum(['R0', 'R1', 'R2', 'R3', 'R4']),
    deniedEffects: z.array(z.string().max(100)).max(20),
    requireApproval: z.array(z.string().max(100)).max(20),
    maximumRetentionDays: z.number().int().min(0).max(3_650),
    minimumPermissionMode: z.enum(['PLAN', 'ASK', 'AUTO_EDIT', 'AUTONOMOUS_SCOPED']).nullable(),
    mcpServers: z.unknown().optional(),
    rules: z.unknown().optional(),
    trust: z.unknown().optional(),
    desktopUse: z.unknown().optional(),
    allowedPluginMarketplaces: z.unknown().optional(),
    trustedPluginPublishers: z.unknown().optional(),
  })
  .strict();

const EFFECT_KINDS = [
  'read',
  'workspace-write',
  'local-mutation',
  'network-write',
  'publication',
  'elevation',
  'production',
  'destructive',
] as const;

const extensionPolicyRuleSchema = z
  .object({
    tool: z.string().min(1).max(80).optional(),
    operation: z.string().min(1).max(80).optional(),
    pathGlob: z.string().min(1).max(1_000).optional(),
    commandGlob: z.string().min(1).max(1_000).optional(),
    domainGlob: z.string().min(1).max(253).optional(),
    outcome: z.enum(['ask', 'deny']),
    reason: z.string().min(1).max(500),
  })
  .strict()
  .refine(
    (rule) =>
      rule.tool !== undefined ||
      rule.operation !== undefined ||
      rule.pathGlob !== undefined ||
      rule.commandGlob !== undefined ||
      rule.domainGlob !== undefined,
  );

const globGroups = z
  .array(z.array(z.string().min(1).max(500)).max(200))
  .max(32)
  .default([]);

const extensionTrustSchema = z
  .object({ repositories: globGroups, domains: globGroups, commands: globGroups })
  .strict();

export const extensionEvaluationSchema = z
  .object({
    allowedTools: z.array(z.string().max(200)).max(256).default([]),
    maximumRisk: z.enum(['R0', 'R1', 'R2', 'R3', 'R4']).default('R4'),
    deniedEffects: z.array(z.enum(EFFECT_KINDS)).max(EFFECT_KINDS.length).default([]),
    requireApproval: z.array(z.enum(EFFECT_KINDS)).max(EFFECT_KINDS.length).default([]),
    rules: z.array(extensionPolicyRuleSchema).max(400).default([]),
    trust: extensionTrustSchema.default({ repositories: [], domains: [], commands: [] }),
  })
  .loose();

const extensionMcpPatternSchema = z
  .object({
    name: z.string().min(1).max(200).optional(),
    command: z.string().min(1).max(1_000).optional(),
    url: z.string().min(1).max(2_048).optional(),
    reason: z.string().min(1).max(500).optional(),
  })
  .strict()
  .refine(
    (pattern) =>
      pattern.name !== undefined || pattern.command !== undefined || pattern.url !== undefined,
  );

export const extensionMcpServerPolicySchema = z
  .object({
    allow: z.array(extensionMcpPatternSchema).max(200).default([]),
    deny: z.array(extensionMcpPatternSchema).max(200).default([]),
  })
  .strict();

/** `plugin-marketplace-policy.ts`: the shape the client reads `allowedPluginMarketplaces` as. */
const extensionMarketplaceAllowlistSchema = z.array(z.string().min(1).max(2_048)).max(100);

/** `readOrganizationMarketplaceAllowlist`: absent or null is no opinion; unreadable refuses all. */
export function extensionReadMarketplaceAllowlist(
  candidate: unknown,
): readonly string[] | undefined {
  return candidate === undefined || candidate === null
    ? undefined
    : (extensionMarketplaceAllowlistSchema.safeParse(candidate).data ?? []);
}

/** `trimTrailing`: the trailing run of `characters`, removed in one pass back from the end. */
function extensionTrimTrailing(text: string, characters: string): string {
  let end = text.length;
  while (end > 0 && characters.includes(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

function extensionNormalizeMarketplace(source: string): string {
  return extensionTrimTrailing(source.trim(), '\\/');
}

/** `marketplaceAllowed`: no list is no policy; a list, even empty, allows only what it names. */
export function extensionMarketplaceAllowed(
  source: string,
  allowlist: readonly string[] | undefined,
): boolean {
  if (allowlist === undefined) return true;
  const wanted = extensionNormalizeMarketplace(source);
  return allowlist.some((allowed) => extensionNormalizeMarketplace(allowed) === wanted);
}

const EXTENSION_GIT_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u;

function extensionValidRef(ref: string): boolean {
  return EXTENSION_GIT_REF_PATTERN.test(ref) && !ref.includes('..') && !ref.endsWith('.lock');
}

function extensionGitLocation(source: string): { readonly kind: 'git' } | undefined {
  const trimmed = source.trim();
  if (!trimmed.startsWith('git+https://')) return undefined;
  const withoutPrefix = trimmed.slice('git+'.length);
  const hashAt = withoutPrefix.indexOf('#');
  const url = hashAt === -1 ? withoutPrefix : withoutPrefix.slice(0, hashAt);
  const ref = hashAt === -1 ? undefined : withoutPrefix.slice(hashAt + 1);
  if (!URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  if (parsed.username !== '' || parsed.password !== '' || parsed.search !== '') return undefined;
  if (ref === undefined) return { kind: 'git' };
  return extensionValidRef(ref) ? { kind: 'git' } : undefined;
}

/** `marketplaceLocation`: what a configured marketplace string refers to, or undefined if unusable. */
export function extensionMarketplaceLocation(
  source: string,
): { readonly kind: 'url' | 'git' | 'folder' } | undefined {
  const trimmed = source.trim();
  if (trimmed.startsWith('git+')) return extensionGitLocation(trimmed);
  if (trimmed.startsWith('https://')) {
    return URL.canParse(trimmed) ? { kind: 'url' } : undefined;
  }
  if (trimmed.startsWith('/') || /^[A-Za-z]:[\\/]/u.test(trimmed)) return { kind: 'folder' };
  return undefined;
}
