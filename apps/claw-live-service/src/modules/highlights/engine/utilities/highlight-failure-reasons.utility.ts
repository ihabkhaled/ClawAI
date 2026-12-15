import { HighlightErrorCode, highlightFailureSideOf, HighlightStage } from '@claw/shared-types';

import {
  HIGHLIGHT_FAILURE_REASON_NAME_MAX_CHARS,
  HIGHLIGHT_FAILURE_REASONS_MAX,
} from '../../contracts/constants/highlight-failure-reasons.constants';
import { HIGHLIGHT_JUDGE_UNIT_PICK_PATTERN } from '../constants/highlight-failure-reasons.constants';
import type {
  HighlightFailedStageFact,
  HighlightFailedUnitFact,
  HighlightPickFact,
} from '../types/highlight-failure-reasons.types';
import type { HighlightStoredFailureReason } from '../../contracts/schemas/highlight-failure-reasons.schema';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';

/**
 * The named reasons of a failed job (ADR-305): the failed units of the stages that failed, counted by stage,
 * code and pick, with the side of each code from the one table in shared-types. A failed stage with no failed
 * unit (its own rule failed, e.g. too few judges) keeps its own code. Bounded, plain codes and the pick's names
 * only: provider text never reaches a unit's `error_code`.
 */
export function buildHighlightFailureReasons(
  stages: readonly HighlightFailedStageFact[],
  units: readonly HighlightFailedUnitFact[],
  picks: readonly HighlightPickFact[],
): HighlightStoredFailureReason[] {
  const counts = new Map<string, HighlightStoredFailureReason>();
  const add = (
    stageName: string,
    codeName: string | null,
    pick: HighlightPickFact | undefined,
  ): void => {
    const stage = toEnumMember(HighlightStage, stageName);
    if (stage === null) return;
    const code =
      toEnumMember(HighlightErrorCode, codeName ?? '') ?? HighlightErrorCode.HIGHLIGHT_STAGE_FAILED;
    const provider = pick?.provider.slice(0, HIGHLIGHT_FAILURE_REASON_NAME_MAX_CHARS) ?? null;
    const model = pick?.model.slice(0, HIGHLIGHT_FAILURE_REASON_NAME_MAX_CHARS) ?? null;
    const key = `${stage}|${code}|${provider ?? ''}|${model ?? ''}`;
    const known = counts.get(key);
    if (known === undefined) {
      counts.set(key, {
        stage,
        code,
        side: highlightFailureSideOf(code),
        provider,
        model,
        count: 1,
      });
    } else {
      known.count += 1;
    }
  };
  const failed = new Set(stages.map((stage) => stage.stage));
  // A unit that only says "its pick can no longer help" repeats the reason of the pick's earlier failures.
  const quorum = HighlightErrorCode.HIGHLIGHT_MODEL_QUORUM;
  const named = (stage: string): boolean =>
    units.some((unit) => unit.stage === stage && unit.errorCode !== quorum);
  for (const unit of units) {
    if (!failed.has(unit.stage)) continue;
    if (unit.errorCode === quorum && named(unit.stage)) continue;
    const position = HIGHLIGHT_JUDGE_UNIT_PICK_PATTERN.exec(unit.unitKey)?.[1];
    const pick =
      position === undefined ? undefined : picks.find((item) => item.position === Number(position));
    add(unit.stage, unit.errorCode, pick);
  }
  for (const stage of stages) {
    if (!units.some((unit) => unit.stage === stage.stage))
      add(stage.stage, stage.errorCode, undefined);
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, HIGHLIGHT_FAILURE_REASONS_MAX);
}
