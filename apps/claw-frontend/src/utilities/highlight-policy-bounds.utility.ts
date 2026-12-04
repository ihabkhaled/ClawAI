// What the server's policy validator would refuse, found while the admin types. The ranges come from
// the server with the policy; the rules over two fields mirror
// `highlight-policy-rules.utility.ts` in live-service, which stays the authority on save.

import type {
  HighlightNumberBound,
  HighlightPlanPolicy,
  HighlightPolicyBounds,
  HighlightPolicyAddedSettings,
  HighlightPolicyConfig,
} from '@claw/shared-types';

import {
  HIGHLIGHT_BYTES_PER_GIB,
  HIGHLIGHT_BYTES_PER_MIB,
  HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
  HIGHLIGHT_DEFAULT_PLAN_PATH,
  HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS,
  HIGHLIGHT_HOURS_PER_DAY,
  HIGHLIGHT_FREE_PLAN_SLUG,
  HIGHLIGHT_PLANS_PATH,
  HIGHLIGHT_POLICY_GLOBAL_FIELDS,
  HIGHLIGHT_POLICY_ORDER_RULES,
  HIGHLIGHT_POLICY_PLAN_FIELDS,
  HIGHLIGHT_UPLOAD_HARD_MAX_BYTES,
} from '@/constants/highlight-admin.constants';
import { HighlightPolicyFieldKind } from '@/enums/highlight.enum';
import type { HighlightPolicyProblem } from '@/types/highlight-admin.types';
import { formatHighlightPolicyValue } from '@/utilities/highlight-admin.utility';

type Problems = Map<string, HighlightPolicyProblem>;

const SIZE_UNIT_BYTES: Partial<Record<HighlightPolicyFieldKind, number>> = {
  [HighlightPolicyFieldKind.MEBIBYTES]: HIGHLIGHT_BYTES_PER_MIB,
  [HighlightPolicyFieldKind.GIBIBYTES]: HIGHLIGHT_BYTES_PER_GIB,
};

/** A range end in the unit the admin types: dollars, whole MiB or the number itself. */
function limitText(value: number, kind: HighlightPolicyFieldKind, isLowest: boolean): string {
  const unit = SIZE_UNIT_BYTES[kind];
  if (unit === undefined) {
    return formatHighlightPolicyValue(value, kind);
  }
  const whole = value / unit;
  return String(isLowest ? Math.ceil(whole) : Math.floor(whole));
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

/** Job records must be kept at least as long as their results can be downloaded (ADR-249). */
function addResultRetentionProblem(found: Problems, config: HighlightPolicyConfig): void {
  const settings: HighlightPolicyAddedSettings = config as HighlightPolicyAddedSettings;
  const hours = settings.resultRetentionHours ?? HIGHLIGHT_DEFAULT_RESULT_RETENTION_HOURS;
  const isShort = hours > config.jobRetentionDays * HIGHLIGHT_HOURS_PER_DAY;
  if (isShort && !found.has('jobRetentionDays')) {
    found.set('jobRetentionDays', {
      messageKey: 'highlights.admin.jobsOutliveResults',
      params: {},
    });
  }
}

/** The largest file that can really be uploaded: the setting, the source cap and 20 GiB, whichever is least. */
function largestUploadBytes(config: HighlightPolicyConfig): number {
  const settings: HighlightPolicyAddedSettings = config as HighlightPolicyAddedSettings;
  return Math.min(
    settings.maxUploadBytes ?? HIGHLIGHT_DEFAULT_MAX_UPLOAD_BYTES,
    config.maxSourceBytes,
    HIGHLIGHT_UPLOAD_HARD_MAX_BYTES,
  );
}

/** A user's open uploads must have room for the largest file; the source cap must hold it. */
function addOpenUploadProblem(found: Problems, config: HighlightPolicyConfig): void {
  const settings: HighlightPolicyAddedSettings = config as HighlightPolicyAddedSettings;
  const cap = settings.maxOpenUploadBytesPerUser;
  if (cap !== undefined && cap < largestUploadBytes(config)) {
    found.set('maxOpenUploadBytesPerUser', {
      messageKey: 'highlights.admin.notBelow',
      params: {},
      fieldLabelKey: 'highlights.admin.maxUploadGib',
    });
  }
  if (settings.maxUploadBytes !== undefined && settings.maxUploadBytes > config.maxSourceBytes) {
    found.set('maxUploadBytes', {
      messageKey: 'highlights.admin.notAbove',
      params: {},
      fieldLabelKey: 'highlights.admin.maxSourceMib',
    });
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
  addResultRetentionProblem(found, config);
  addOpenUploadProblem(found, config);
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
