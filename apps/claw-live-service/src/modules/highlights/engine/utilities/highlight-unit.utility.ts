import { HighlightErrorCode, type HighlightStage } from '@claw/shared-types';

import { HighlightWorkUnitStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
import { HIGHLIGHT_STAGE_RULES } from '../../contracts/constants/highlight-stage.constants';
import type { HighlightJsonValue } from '../../contracts/types/highlight-json.types';
import type {
  HighlightStageHandler,
  HighlightStageRule,
  HighlightUnitTally,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HIGHLIGHT_RATIO_EPSILON } from '../constants/highlight-engine-runtime.constants';
import type { HighlightUnitRow, HighlightWavePlan } from '../types/highlight-engine.types';

export function isEndedUnit(unit: HighlightUnitRow): boolean {
  return (
    unit.status === HighlightWorkUnitStatus.DONE || unit.status === HighlightWorkUnitStatus.FAILED
  );
}

export function toWorkUnit(unit: HighlightUnitRow, stage: HighlightStage): WorkUnit {
  return {
    id: unit.id,
    stage,
    unitKey: unit.unitKey,
    phase: unit.phase,
    attempts: unit.attempts,
    input: unit.input as HighlightJsonValue,
  };
}

export function toUnitTally(unit: HighlightUnitRow): HighlightUnitTally {
  return {
    unitKey: unit.unitKey,
    phase: unit.phase,
    failed: unit.status === HighlightWorkUnitStatus.FAILED,
    result:
      unit.status === HighlightWorkUnitStatus.DONE ? (unit.result as HighlightJsonValue) : null,
  };
}

/**
 * Which wave runs next and whether a new one may be planned. `planPhase` is asked for the lowest
 * missing phase above 0, only once every unit below it has ended.
 */
export function highlightWavePlan(units: readonly HighlightUnitRow[]): HighlightWavePlan {
  const open = units.filter((unit) => !isEndedUnit(unit)).map((unit) => unit.phase);
  const openPhase = open.length === 0 ? null : Math.min(...open);
  const phases = new Set(units.map((unit) => unit.phase));
  let missing = HIGHLIGHT_FIRST_PHASE + 1;
  while (phases.has(missing)) missing += 1;
  const ready = units.length > 0 && (openPhase === null || openPhase >= missing);
  return { openPhase, askPhase: ready ? missing : null };
}

/** Rejects a plan a handler must never return: it is a bug in that stage. */
export function assertUnitSpecs(specs: readonly UnitSpec[], onlyPhase: number | null): void {
  const keys = new Set<string>();
  for (const spec of specs) {
    const phaseOk =
      Number.isInteger(spec.phase) &&
      spec.phase >= HIGHLIGHT_FIRST_PHASE &&
      (onlyPhase === null || spec.phase === onlyPhase);
    if (spec.unitKey === '' || keys.has(spec.unitKey) || !phaseOk) {
      throw new Error('HIGHLIGHT_STAGE_PLAN_INVALID');
    }
    keys.add(spec.unitKey);
  }
}

function failedShareLimit(stage: HighlightStage): number {
  const rules = new Map<string, HighlightStageRule>(Object.entries(HIGHLIGHT_STAGE_RULES));
  return rules.get(stage)?.maxFailedUnitRatio ?? 0;
}

/** True when the failed share is above what the stage tolerates. */
export function exceedsFailedShare(stage: HighlightStage, failed: number, total: number): boolean {
  return failed > total * failedShareLimit(stage) + HIGHLIGHT_RATIO_EPSILON;
}

/**
 * The code a stage fails with when too many of its units failed. A stage that tolerates gaps says
 * so; a stage that tolerates none keeps the unit's own code (SOURCE_TOO_LONG, NO_CLIPS, ...).
 */
export function failedShareCode(
  stage: HighlightStage,
  units: readonly HighlightUnitRow[],
): HighlightErrorCode {
  if (failedShareLimit(stage) > 0) {
    return HighlightErrorCode.HIGHLIGHT_TOO_MANY_GAPS;
  }
  const failed = units.find((unit) => unit.status === HighlightWorkUnitStatus.FAILED);
  const code = toEnumMember(HighlightErrorCode, failed?.errorCode ?? '');
  return code ?? HighlightErrorCode.HIGHLIGHT_STAGE_FAILED;
}

/**
 * True when the stage can be failed before every unit ended, to stop paying for work that cannot
 * save it. Only when more units cannot lower the failed share: no later wave, or no tolerance.
 */
export function failsEarly(
  handler: HighlightStageHandler,
  units: readonly HighlightUnitRow[],
): boolean {
  const failed = units.filter((unit) => unit.status === HighlightWorkUnitStatus.FAILED).length;
  const fixedTotal = handler.planPhase === undefined || failedShareLimit(handler.stage) === 0;
  return failed > 0 && fixedTotal && exceedsFailedShare(handler.stage, failed, units.length);
}
