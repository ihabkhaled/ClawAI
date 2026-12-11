import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightWorkUnitStatus } from '../../../../generated/prisma';
import type { StageContext } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_ENGINE_TIMINGS } from '../constants/highlight-engine-runtime.constants';
import { HighlightStageResultKind } from '../enums/highlight-stage-result-kind.enum';
import { HighlightJobStateRepository } from '../repositories/highlight-job-state.repository';
import type {
  HighlightEngineTimings,
  HighlightStageResult,
  HighlightUnitRow,
  HighlightWaveRequest,
  HighlightWaveState,
} from '../types/highlight-engine.types';
import { createAbortGate } from '../utilities/highlight-abort-gate.utility';
import { failsEarly, isEndedUnit } from '../utilities/highlight-unit.utility';
import { HighlightUnitManager } from './highlight-unit.manager';

/**
 * Runs the units of one phase of one stage, at most `concurrency` at once. It stops starting
 * units after an abort, a pause, a rewind or when the stage cannot succeed any more, and lets the
 * units already running finish (their paid results commit). After an abort it waits a bounded
 * time. When only retry backoffs are left it answers WAIT, so the job frees its slot.
 */
@Injectable()
export class HighlightWaveManager {
  private readonly logger = new Logger(HighlightWaveManager.name);

  constructor(
    private readonly state: HighlightJobStateRepository,
    private readonly units: HighlightUnitManager,
    @Inject(HIGHLIGHT_ENGINE_TIMINGS) private readonly timings: HighlightEngineTimings,
  ) {}

  async run(request: HighlightWaveRequest): Promise<HighlightStageResult> {
    const { signal } = request.session.keeper;
    const wave: HighlightWaveState = {
      running: new Map(),
      pause: null,
      rewound: false,
      stageError: null,
      failure: null,
    };
    const gate = createAbortGate(signal, this.timings.abortGraceMs);
    try {
      for (;;) {
        const units = await this.waveUnits(request);
        if (this.mayStart(request, wave, units)) this.fill(request, wave, units);
        if (wave.running.size === 0) break;
        await this.nextEvent(request, wave, units, gate.passed);
        if (gate.isExpired()) {
          this.logger.warn(
            `abandoned ${String(wave.running.size)} unit(s) that ignored the abort jobId=${request.job.id} stage=${request.handler.stage}`,
          );
          break;
        }
      }
    } finally {
      gate.dispose();
    }
    return this.verdict(request, wave);
  }

  private async waveUnits(request: HighlightWaveRequest): Promise<HighlightUnitRow[]> {
    const all = await this.state.listUnits(request.job.id, request.handler.stage);
    return all.filter((unit) => unit.phase === request.phase);
  }

  private mayStart(
    request: HighlightWaveRequest,
    wave: HighlightWaveState,
    units: readonly HighlightUnitRow[],
  ): boolean {
    return (
      !request.session.keeper.signal.aborted &&
      wave.pause === null &&
      !wave.rewound &&
      wave.stageError === null &&
      wave.failure === null &&
      !failsEarly(request.handler, units)
    );
  }

  private fill(
    request: HighlightWaveRequest,
    wave: HighlightWaveState,
    units: readonly HighlightUnitRow[],
  ): void {
    const limit = this.limit(request);
    const now = Date.now();
    const due = units.filter(
      (unit) =>
        unit.status === HighlightWorkUnitStatus.PENDING &&
        !wave.running.has(unit.id) &&
        (unit.nextAttemptAt === null || unit.nextAttemptAt.getTime() <= now),
    );
    for (const unit of due.slice(0, Math.max(0, limit - wave.running.size))) {
      const running = this.units
        .run(request, unit, (reason) => {
          wave.pause ??= reason;
        })
        .then((settlement) => {
          wave.rewound ||= settlement.rewound === true;
          wave.stageError ??= settlement.stageError ?? null;
        })
        .catch((error: unknown) => {
          wave.failure ??= { error };
        })
        .finally(() => {
          wave.running.delete(unit.id);
        });
      wave.running.set(unit.id, running);
    }
  }

  private limit(request: HighlightWaveRequest): number {
    const { lease, policy, plan } = request.session;
    const ctx: StageContext = { lease, job: request.job, policy, plan };
    const wanted = Math.floor(request.handler.concurrency(ctx));
    return Number.isFinite(wanted) && wanted > 1 ? wanted : 1;
  }

  /** A unit ending, a free slot's backoff coming due, or the end of the abort grace. */
  private async nextEvent(
    request: HighlightWaveRequest,
    wave: HighlightWaveState,
    units: readonly HighlightUnitRow[],
    abortPassed: Promise<void>,
  ): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const events: Promise<void>[] = [...wave.running.values(), abortPassed];
    const dueAt = this.earliestBackoff(units, wave);
    const hasSlot = wave.running.size < this.limit(request);
    if (hasSlot && dueAt !== null && dueAt > Date.now()) {
      events.push(
        new Promise((resolve) => {
          timer = setTimeout(resolve, dueAt - Date.now());
        }),
      );
    }
    await Promise.race(events);
    clearTimeout(timer);
  }

  private earliestBackoff(
    units: readonly HighlightUnitRow[],
    wave: HighlightWaveState,
  ): number | null {
    const times = units
      .filter(
        (unit) => unit.status === HighlightWorkUnitStatus.PENDING && !wave.running.has(unit.id),
      )
      .flatMap((unit) => (unit.nextAttemptAt === null ? [] : [unit.nextAttemptAt.getTime()]));
    return times.length === 0 ? null : Math.min(...times);
  }

  private async verdict(
    request: HighlightWaveRequest,
    wave: HighlightWaveState,
  ): Promise<HighlightStageResult> {
    if (request.session.keeper.signal.aborted) {
      return { kind: HighlightStageResultKind.INTERRUPTED };
    }
    if (wave.failure !== null) throw wave.failure.error;
    if (wave.rewound) return { kind: HighlightStageResultKind.REWOUND };
    if (wave.stageError !== null) {
      return { kind: HighlightStageResultKind.FAIL, errorCode: wave.stageError };
    }
    const units = await this.waveUnits(request);
    // A stage that cannot succeed fails now: asking the user to pay to resume it would be wrong.
    if (failsEarly(request.handler, units)) return { kind: HighlightStageResultKind.NEXT };
    if (wave.pause !== null) return { kind: HighlightStageResultKind.PAUSE, reason: wave.pause };
    if (units.every(isEndedUnit)) return { kind: HighlightStageResultKind.NEXT };
    // A unit with no retry time is due now (a unit another write put back).
    const dueAt = this.earliestBackoff(units, wave) ?? Date.now();
    return { kind: HighlightStageResultKind.WAIT, resumeAt: new Date(dueAt) };
  }
}
