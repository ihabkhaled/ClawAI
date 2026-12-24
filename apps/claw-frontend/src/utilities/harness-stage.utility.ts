import { HARNESS_ACTOR_NAME_KEYS, HARNESS_STAGE_RULES } from '@/constants/harness-stage.constants';
import type { HarnessStageText } from '@/enums/harness-stage-text.enum';
import type {
  HarnessStageDetailRule,
  HarnessStageInput,
  ResolvedHarnessStage,
  ShownHarnessStage,
} from '@/types/harness-stage.types';
import type { TranslateFunction } from '@/types/i18n.types';
import {
  resolveRouterTraceDescription,
  resolveRouterTraceLabel,
} from '@/utilities/router-trace-label.utility';

type Params = Record<string, string | number>;

function paramsOf(...matches: Array<RegExpExecArray | null>): Params {
  const params: Params = {};
  for (const match of matches) {
    for (const [name, value] of Object.entries(match?.groups ?? {})) {
      if (value !== undefined) {
        params[name] = value;
      }
    }
  }
  return params;
}

function say(t: TranslateFunction, key: HarnessStageText, params: Params): string {
  return t(`harnessStage.${key}`, params);
}

function sayDetail(
  rule: HarnessStageDetailRule,
  match: RegExpExecArray | null,
  params: Params,
  t: TranslateFunction,
): string {
  const all = { ...params, ...paramsOf(match) };
  const sentences = [say(t, rule.key, all)];
  for (const extra of rule.extra ?? []) {
    if (all[extra.group] !== undefined) {
      sentences.push(say(t, extra.key, all));
    }
  }
  return sentences.join(' ');
}

function resolveDetail(
  detail: string | undefined,
  rules: ReadonlyArray<HarnessStageDetailRule> | undefined,
  params: Params,
  t: TranslateFunction,
): string | undefined {
  if (detail === undefined || detail === '' || rules === undefined) {
    return detail;
  }
  for (const rule of rules) {
    if (rule.pattern === undefined) {
      return sayDetail(rule, null, params, t);
    }
    const match = rule.pattern.exec(detail);
    if (match !== null) {
      return sayDetail(rule, match, params, t);
    }
  }
  return detail;
}

/** Who acts, in the app language when the server names a part of the platform; a model's own name stays as it is. */
export function resolveHarnessActorName(
  actorName: string | undefined,
  t: TranslateFunction,
): string | undefined {
  if (actorName === undefined) {
    return undefined;
  }
  const key = Object.hasOwn(HARNESS_ACTOR_NAME_KEYS, actorName)
    ? HARNESS_ACTOR_NAME_KEYS[actorName]
    : undefined;
  return key === undefined ? actorName : say(t, key, {});
}

/**
 * Finds a server stage by its id (and its English words where several share one id) and words it from the
 * dictionary. `label` is `null` for a stage no rule knows, so the caller shows the server's text for it.
 */
export function resolveHarnessStage(
  stage: HarnessStageInput,
  t: TranslateFunction,
): ResolvedHarnessStage {
  const actorName = resolveHarnessActorName(stage.actorName, t);
  for (const rule of HARNESS_STAGE_RULES) {
    const idMatch = rule.id === undefined ? null : rule.id.exec(stage.id);
    if (rule.id !== undefined && idMatch === null) {
      continue;
    }
    const labelMatch = rule.label === undefined ? null : rule.label.exec(stage.label);
    if (rule.label !== undefined && labelMatch === null) {
      continue;
    }
    const params = paramsOf(idMatch, labelMatch);
    return {
      label: say(t, rule.labelKey, params),
      detail: resolveDetail(stage.detail, rule.details, params, t),
      actorName,
    };
  }
  return { label: null, detail: stage.detail, actorName };
}

/**
 * A stage's words as the harness panel shows them: the page's dictionary by the stage id (the harness rules,
 * then the router trace's), and the server's own text only for a stage the page does not know.
 */
export function resolveShownStage(
  stage: HarnessStageInput,
  t: TranslateFunction,
): ShownHarnessStage {
  const resolved = resolveHarnessStage(stage, t);
  if (resolved.label !== null) {
    return { label: resolved.label, detail: resolved.detail, actorName: resolved.actorName };
  }
  return {
    label: resolveRouterTraceLabel(stage.id, t, stage.label),
    detail: resolveRouterTraceDescription(stage.id, t, stage.detail),
    actorName: resolved.actorName,
  };
}

/**
 * The words of the line the panel's headline shows: the server hands the page only that stage's English label,
 * so the stage is found again among the stages the panel holds (the latest one with that label).
 */
export function resolveCurrentStageLabel(
  stages: ReadonlyArray<{ id: string; label: string; description?: string }> | undefined,
  currentLabel: string,
  t: TranslateFunction,
): string {
  const current = stages?.findLast((stage) => stage.label === currentLabel);
  return current === undefined
    ? currentLabel
    : resolveShownStage({ id: current.id, label: current.label, detail: current.description }, t)
        .label;
}
