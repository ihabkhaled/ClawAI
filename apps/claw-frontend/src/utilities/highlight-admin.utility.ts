import type { HighlightPlanPolicy, HighlightPolicyConfig } from '@claw/shared-types';

import {
  HIGHLIGHT_BYTES_PER_GIB,
  HIGHLIGHT_BYTES_PER_MIB,
  HIGHLIGHT_DEFAULT_PLAN_PATH,
  HIGHLIGHT_PLANS_PATH,
  HIGHLIGHT_POLICY_GLOBAL_FIELDS,
  HIGHLIGHT_POLICY_PLAN_FIELDS,
} from '@/constants/highlight-admin.constants';
import { HighlightPolicyFieldKind } from '@/enums/highlight.enum';
import type {
  HighlightPolicyBuild,
  HighlightPolicyDraft,
  HighlightPolicyPlanSection,
  HighlightPolicyProblem,
  HighlightPolicyRow,
} from '@/types/highlight-admin.types';
import { parseMajorToMicroUsd } from '@/utilities/credit.utility';
import { microUsdToDecimalString } from '@/utilities/model-cost.utility';
import { platformModelRefsWithStyles } from '@/utilities/platform-model-chain.utility';

/** The bytes in one typed unit of a size field; every other kind is typed as it is stored. */
const BYTES_PER_UNIT: Partial<Record<HighlightPolicyFieldKind, number>> = {
  [HighlightPolicyFieldKind.MEBIBYTES]: HIGHLIGHT_BYTES_PER_MIB,
  [HighlightPolicyFieldKind.GIBIBYTES]: HIGHLIGHT_BYTES_PER_GIB,
};

export function formatHighlightPolicyValue(
  value: number | null,
  kind: HighlightPolicyFieldKind,
): string {
  if (value === null) {
    return '';
  }
  if (kind === HighlightPolicyFieldKind.MONEY) {
    return microUsdToDecimalString(value);
  }
  return String(value / (BYTES_PER_UNIT[kind] ?? 1));
}

/**
 * A range end as the field takes it: byte settings are typed in whole MiB or GiB, so a floor of one byte reads
 * "1", never a long fraction.
 */
export function formatHighlightPolicyBound(
  value: number,
  kind: HighlightPolicyFieldKind,
  round: (units: number) => number,
): string {
  const unit = BYTES_PER_UNIT[kind];
  return unit === undefined ? formatHighlightPolicyValue(value, kind) : String(round(value / unit));
}

function parseWhole(text: string): number | undefined {
  const parsed = Number(text);
  return text !== '' && Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

/** `undefined` = not a usable value; `null` = no limit (only for an optional field). */
export function parseHighlightPolicyValue(
  text: string,
  kind: HighlightPolicyFieldKind,
): number | null | undefined {
  const trimmed = text.trim();
  if (kind === HighlightPolicyFieldKind.OPTIONAL_INTEGER && trimmed === '') {
    return null;
  }
  if (kind === HighlightPolicyFieldKind.MONEY) {
    // Parsed digit by digit, so a typed price never goes through floating point.
    return parseMajorToMicroUsd(trimmed) ?? undefined;
  }
  const whole = parseWhole(trimmed);
  return whole === undefined ? undefined : whole * (BYTES_PER_UNIT[kind] ?? 1);
}

function planPath(slug: string | null, key: string): string {
  return slug === null
    ? `${HIGHLIGHT_DEFAULT_PLAN_PATH}.${key}`
    : `${HIGHLIGHT_PLANS_PATH}.${slug}.${key}`;
}

function policyRow(
  draft: HighlightPolicyDraft,
  path: string,
  value: number | null,
  labelKey: string,
  kind: HighlightPolicyFieldKind,
): HighlightPolicyRow {
  const typed = draft.texts[path];
  return {
    path,
    labelKey,
    value: typed ?? formatHighlightPolicyValue(value, kind),
    isInvalid: typed !== undefined && parseHighlightPolicyValue(typed, kind) === undefined,
    isOptional: kind === HighlightPolicyFieldKind.OPTIONAL_INTEGER,
    problem: null,
  };
}

export function highlightPolicyGlobalRows(draft: HighlightPolicyDraft): HighlightPolicyRow[] {
  return HIGHLIGHT_POLICY_GLOBAL_FIELDS.map((field) =>
    policyRow(draft, field.key, draft.config[field.key], field.labelKey, field.kind),
  );
}

function planSection(
  draft: HighlightPolicyDraft,
  slug: string | null,
  plan: HighlightPlanPolicy,
): HighlightPolicyPlanSection {
  return {
    slug,
    enabled: plan.enabled,
    enabledProblem: null,
    rows: HIGHLIGHT_POLICY_PLAN_FIELDS.map((field) =>
      policyRow(draft, planPath(slug, field.key), plan[field.key], field.labelKey, field.kind),
    ),
  };
}

export function highlightPolicyPlanSections(
  draft: HighlightPolicyDraft,
): HighlightPolicyPlanSection[] {
  return [
    ...Object.entries(draft.config.plans).map(([slug, plan]) => planSection(draft, slug, plan)),
    planSection(draft, null, draft.config.defaultPlan),
  ];
}

function applyPlanTexts(
  plan: HighlightPlanPolicy,
  slug: string | null,
  texts: Record<string, string>,
  invalid: string[],
): HighlightPlanPolicy {
  const next: Record<string, unknown> = { ...plan };
  for (const field of HIGHLIGHT_POLICY_PLAN_FIELDS) {
    const path = planPath(slug, field.key);
    const typed = texts[path];
    if (typed !== undefined) {
      const parsed = parseHighlightPolicyValue(typed, field.kind);
      if (parsed === undefined) {
        invalid.push(path);
      } else {
        next[field.key] = parsed;
      }
    }
  }
  return next as HighlightPlanPolicy;
}

/** The config to save: only a field the admin typed in is replaced. */
export function buildHighlightPolicyConfig(draft: HighlightPolicyDraft): HighlightPolicyBuild {
  const invalidPaths: string[] = [];
  const globals: Record<string, unknown> = {};
  for (const field of HIGHLIGHT_POLICY_GLOBAL_FIELDS) {
    const typed = draft.texts[field.key];
    if (typed !== undefined) {
      const parsed = parseHighlightPolicyValue(typed, field.kind);
      if (parsed === undefined || parsed === null) {
        invalidPaths.push(field.key);
      } else {
        globals[field.key] = parsed;
      }
    }
  }
  const plans = Object.fromEntries(
    Object.entries(draft.config.plans).map(([slug, plan]) => [
      slug,
      applyPlanTexts(plan, slug, draft.texts, invalidPaths),
    ]),
  );
  const { platformModelChains: chains } = draft.config;
  const config: HighlightPolicyConfig = {
    ...draft.config,
    ...(globals as Partial<HighlightPolicyConfig>),
    // The request style is the connector's, never what was stored (rules/71).
    platformModelChains: {
      vision: platformModelRefsWithStyles(chains.vision),
      text: platformModelRefsWithStyles(chains.text),
      // Optional: written only when present, an older live-service refuses a key it does not know.
      ...(chains.speech === undefined || chains.speech.length === 0
        ? {}
        : { speech: platformModelRefsWithStyles(chains.speech) }),
      ...(chains.speechClip === undefined || chains.speechClip.length === 0
        ? {}
        : { speechClip: platformModelRefsWithStyles(chains.speechClip) }),
    },
    plans,
    defaultPlan: applyPlanTexts(draft.config.defaultPlan, null, draft.texts, invalidPaths),
  };
  return { config, invalidPaths };
}

export function parseHighlightPlatformList(text: string): string[] {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/** The rows with what the server would refuse written on them. */
export function withHighlightRowProblems(
  rows: readonly HighlightPolicyRow[],
  problems: ReadonlyMap<string, HighlightPolicyProblem>,
): HighlightPolicyRow[] {
  return rows.map((row) => ({ ...row, problem: problems.get(row.path) ?? null }));
}

export function withHighlightPlanProblems(
  sections: readonly HighlightPolicyPlanSection[],
  problems: ReadonlyMap<string, HighlightPolicyProblem>,
): HighlightPolicyPlanSection[] {
  return sections.map((section) => ({
    ...section,
    enabledProblem:
      section.slug === null
        ? (problems.get(`${HIGHLIGHT_DEFAULT_PLAN_PATH}.enabled`) ?? null)
        : null,
    rows: withHighlightRowProblems(section.rows, problems),
  }));
}
