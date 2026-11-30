// What the server's policy validator would refuse, found while the admin types. The ranges come from
// the server with the policy; the rules over two fields mirror
// `highlight-policy-rules.utility.ts` in live-service, which stays the authority on save.

import type {
  HighlightNumberBound,
  HighlightPlanPolicy,
  HighlightPolicyBounds,
  HighlightPolicyConfig,
} from '@claw/shared-types';

import {
  HIGHLIGHT_BYTES_PER_MIB,
  HIGHLIGHT_DEFAULT_PLAN_PATH,
  HIGHLIGHT_FREE_PLAN_SLUG,
  HIGHLIGHT_PLANS_PATH,
  HIGHLIGHT_POLICY_GLOBAL_FIELDS,
  HIGHLIGHT_POLICY_ORDER_RULES,
  HIGHLIGHT_POLICY_PLAN_FIELDS,
} from '@/constants/highlight-admin.constants';
import { HighlightPolicyFieldKind } from '@/enums/highlight.enum';
import type { HighlightPolicyProblem } from '@/types/highlight-admin.types';
import { formatHighlightPolicyValue } from '@/utilities/highlight-admin.utility';

type Problems = Map<string, HighlightPolicyProblem>;

/** A range end in the unit the admin types: dollars, whole MiB or the number itself. */
function limitText(value: number, kind: HighlightPolicyFieldKind, isLowest: boolean): string {
  if (kind !== HighlightPolicyFieldKind.MEBIBYTES) {
    return formatHighlightPolicyValue(value, kind);
  }
  const mebibytes = value / HIGHLIGHT_BYTES_PER_MIB;
  return String(isLowest ? Math.ceil(mebibytes) : Math.floor(mebibytes));
}

function rangeProblem(
  value: number | null | undefined,
  bound: HighlightNumberBound | undefined,
  kind: HighlightPolicyFieldKind,
): HighlightPolicyProblem | null {
  if (value === null || value === undefined || bound === undefined) {
    return null;
  }
  if (bound.allowed !== undefined) {
    return bound.allowed.includes(value)
      ? null
      : { messageKey: 'highlights.admin.oneOf', params: { values: bound.allowed.join(', ') } };
  }
  return value >= bound.min && value <= bound.max
    ? null
    : {
        messageKey: 'highlights.admin.outOfRange',
        params: { min: limitText(bound.min, kind, true), max: limitText(bound.max, kind, false) },
      };
}

function addPlanProblems(
  found: Problems,
  prefix: string,
  plan: HighlightPlanPolicy,
  bounds: HighlightPolicyBounds,
): void {
  for (const field of HIGHLIGHT_POLICY_PLAN_FIELDS) {
    const problem = rangeProblem(plan[field.key], bounds.plan[field.key], field.kind);
    if (problem !== null) {
      found.set(`${prefix}.${field.key}`, problem);
    }
  }
}

/** An enabled plan must be priced, unless it is the free plan. */
function addPriceProblems(found: Problems, slug: string, plan: HighlightPlanPolicy): void {
  if (!plan.enabled || slug === HIGHLIGHT_FREE_PLAN_SLUG) {
    return;
  }
  for (const key of ['priceMicroUsdPerSourceMinute', 'priceMicroUsdPerRendition'] as const) {
    if (plan[key] === 0) {
      found.set(`${HIGHLIGHT_PLANS_PATH}.${slug}.${key}`, {
        messageKey: 'highlights.admin.freeOnlyZero',
        params: {},
      });
    }
  }
}

function addOrderProblems(found: Problems, config: HighlightPolicyConfig): void {
  for (const rule of HIGHLIGHT_POLICY_ORDER_RULES) {
    const value = config[rule.field];
    const other = config[rule.other];
    const isBroken = rule.mustBeAtLeast ? value < other : value > other;
    if (isBroken && !found.has(rule.field)) {
      const label = HIGHLIGHT_POLICY_GLOBAL_FIELDS.find((field) => field.key === rule.other);
      found.set(rule.field, {
        messageKey: rule.mustBeAtLeast ? 'highlights.admin.notBelow' : 'highlights.admin.notAbove',
        params: {},
        fieldLabelKey: label?.labelKey,
      });
    }
  }
}

/** Problems by field path. Empty when the server sent no ranges: it still validates on save. */
export function highlightPolicyProblems(
  config: HighlightPolicyConfig,
  bounds: HighlightPolicyBounds | undefined,
): Map<string, HighlightPolicyProblem> {
  const found: Problems = new Map();
  if (bounds === undefined) {
    return found;
  }
  for (const field of HIGHLIGHT_POLICY_GLOBAL_FIELDS) {
    const problem = rangeProblem(config[field.key], bounds.global[field.key], field.kind);
    if (problem !== null) {
      found.set(field.key, problem);
    }
  }
  addOrderProblems(found, config);
  for (const [slug, plan] of Object.entries(config.plans)) {
    addPlanProblems(found, `${HIGHLIGHT_PLANS_PATH}.${slug}`, plan, bounds);
    addPriceProblems(found, slug, plan);
  }
  addPlanProblems(found, HIGHLIGHT_DEFAULT_PLAN_PATH, config.defaultPlan, bounds);
  if (config.defaultPlan.enabled) {
    found.set(`${HIGHLIGHT_DEFAULT_PLAN_PATH}.enabled`, {
      messageKey: 'highlights.admin.defaultPlanOff',
      params: {},
    });
  }
  return found;
}
