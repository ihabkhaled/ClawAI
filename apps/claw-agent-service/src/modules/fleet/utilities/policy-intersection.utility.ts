import { UNCONSTRAINED_POLICY } from '../constants/organization-policy.constants';
import {
  POLICY_EFFECT_KINDS,
  POLICY_PERMISSION_MODES,
  POLICY_RISK_CLASSES,
} from '../dto/organization-policy.dto';
import {
  mergeMcpServers,
  mergeRules,
  mergeTrust,
  parseStoredGuardrails,
} from './policy-guardrails.utility';
import { normalizeMarketplaceSource } from './plugin-marketplace-source.utility';

import type { EffectivePolicy, StoredOrganizationPolicy } from '../types/organization-policy.types';

/**
 * An empty allowlist means "everything", so intersecting two of them cannot be
 * a plain set intersection: `[] ∩ ['a']` must be `['a']`, not `[]`.
 */
function intersectAllowList(left: readonly string[], right: readonly string[]): string[] {
  if (left.length === 0) return [...right];
  if (right.length === 0) return [...left];
  const rightSet = new Set(right);
  return left.filter((entry) => rightSet.has(entry));
}

function union(left: readonly string[], right: readonly string[]): string[] {
  return [...new Set([...left, ...right])];
}

function strictestRisk(left: string, right: string): string {
  const rank = (value: string): number => {
    const index = POLICY_RISK_CLASSES.indexOf(value as (typeof POLICY_RISK_CLASSES)[number]);
    return index === -1 ? POLICY_RISK_CLASSES.length - 1 : index;
  };
  return rank(left) <= rank(right) ? left : right;
}

/**
 * The strictest floor wins, and an unset floor constrains nothing.
 *
 * `PLAN` is the most constraining mode and sits first in the list, so a lower
 * index is stricter — the same direction as risk, deliberately, so a reader
 * does not have to remember two orderings.
 */
function strictestMode(left: string | null, right: string | null): string | null {
  if (left === null) return right;
  if (right === null) return left;
  const rank = (value: string): number => {
    const index = POLICY_PERMISSION_MODES.indexOf(
      value as (typeof POLICY_PERMISSION_MODES)[number],
    );
    return index === -1 ? POLICY_PERMISSION_MODES.length - 1 : index;
  };
  return rank(left) <= rank(right) ? left : right;
}

/**
 * Marketplace allowlists: no opinion (undefined) constrains nothing, so only
 * organizations that set a list narrow. Two lists keep the sources both name;
 * `[]` ("none allowed") therefore stays `[]`. Sources are compared the way the
 * client compares them (trimmed, trailing separators removed), so a row stored
 * as `https://m.example/` still matches another organization's `https://m.example`.
 */
function intersectMarketplaces(
  left: readonly string[] | undefined,
  right: readonly string[] | undefined,
): readonly string[] | undefined {
  if (left === undefined) return right;
  if (right === undefined) return left;
  const rightSet = new Set(right.map(normalizeMarketplaceSource));
  return left.filter((entry) => rightSet.has(normalizeMarketplaceSource(entry)));
}

/**
 * The stored column as a list. A block that is not a string array still meant
 * "restrict", so it reads as none allowed rather than as no opinion.
 */
function readMarketplaces(stored: unknown): readonly string[] | undefined {
  if (stored === undefined || stored === null) return undefined;
  return Array.isArray(stored) && stored.every((entry) => typeof entry === 'string')
    ? (stored as string[])
    : [];
}

function withMarketplaces(list: readonly string[] | undefined): {
  allowedPluginMarketplaces?: readonly string[];
} {
  return list === undefined ? {} : { allowedPluginMarketplaces: list };
}

/**
 * Combines every organization the user belongs to into one policy.
 *
 * Always the stricter of each pair. A user in a permissive organization and a
 * strict one must not be able to escape the strict one by holding both
 * memberships, which is exactly what a union or a "most recent wins" rule would
 * allow. The result is therefore never weaker than any single input, and a user
 * in no organization gets `UNCONSTRAINED_POLICY`.
 */
export function intersectPolicies(policies: readonly EffectivePolicy[]): EffectivePolicy {
  return policies.reduce<EffectivePolicy>(
    (accumulated, policy) => ({
      allowedTools: intersectAllowList(accumulated.allowedTools, policy.allowedTools),
      allowedModels: intersectAllowList(accumulated.allowedModels, policy.allowedModels),
      maximumRisk: strictestRisk(accumulated.maximumRisk, policy.maximumRisk),
      // Denials and required approvals are unions: anything either organization
      // refuses stays refused.
      deniedEffects: union(accumulated.deniedEffects, policy.deniedEffects),
      requireApproval: union(accumulated.requireApproval, policy.requireApproval),
      maximumRetentionDays: Math.min(accumulated.maximumRetentionDays, policy.maximumRetentionDays),
      minimumPermissionMode: strictestMode(
        accumulated.minimumPermissionMode,
        policy.minimumPermissionMode,
      ),
      rules: mergeRules(accumulated.rules, policy.rules),
      trust: mergeTrust(accumulated.trust, policy.trust),
      mcpServers: mergeMcpServers(accumulated.mcpServers, policy.mcpServers),
      ...withMarketplaces(
        intersectMarketplaces(
          accumulated.allowedPluginMarketplaces,
          policy.allowedPluginMarketplaces,
        ),
      ),
    }),
    UNCONSTRAINED_POLICY,
  );
}

/**
 * Narrows a stored row to the shape a client is given.
 *
 * The row's `id`, `organizationId` and timestamps are dropped on purpose: a
 * member of two organizations must not learn one's identity from the other's
 * policy.
 */
export function toEffectivePolicy(policy: StoredOrganizationPolicy): EffectivePolicy {
  const guardrails = parseStoredGuardrails(policy);
  return {
    allowedTools: policy.allowedTools,
    allowedModels: policy.allowedModels,
    maximumRisk: policy.maximumRisk,
    // An unreadable rules/trust/MCP block still meant "restrict"; refusing
    // every effect is the one fail-closed answer the client cannot misread.
    deniedEffects: guardrails.unreadable ? [...POLICY_EFFECT_KINDS] : policy.deniedEffects,
    requireApproval: policy.requireApproval,
    maximumRetentionDays: policy.maximumRetentionDays,
    minimumPermissionMode: policy.minimumPermissionMode,
    rules: guardrails.rules,
    trust: guardrails.trust,
    mcpServers: guardrails.mcpServers,
    ...withMarketplaces(readMarketplaces(policy.allowedPluginMarketplaces)),
  };
}
