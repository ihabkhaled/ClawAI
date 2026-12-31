import { AsyncLocalStorage } from 'node:async_hooks';

import { ClawEffortProfile, EffortResolutionKind, TokenLedgerContext } from '@claw/shared-types';
import { resolveEffort } from '@claw/shared-utilities';

import type { Prisma } from '../../../generated/prisma';
import {
  EFFORT_NATIVE_VALUE_BY_PROFILE,
  EFFORT_OFF_VALUE,
  EFFORT_PARAMETER_PREFIX,
  EFFORT_REJECTION_PATTERN,
  EFFORT_REJECTION_STATUSES,
  FIXED_LOW_EFFORT_WORKFLOWS,
  OLLAMA_EFFORT_PROVIDERS,
  PICKABLE_EFFORTS,
} from '../constants/turn-effort.constants';
import type { CreateMessageData } from '../types/chat-messages.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { EffortTarget, SentEffort, TurnEffortScope } from '../types/turn-effort.types';

/**
 * The effort the user picked for this turn. A request gets it from `EffortInterceptor`; routed work, which carries no
 * request, gets the value stored on the user's message. Every model call of every chat surface reads it here.
 */
const effortStorage = new AsyncLocalStorage<TurnEffortScope>();

function targetKey(target: EffortTarget): string {
  return `${target.provider}/${target.model}`;
}

/** A level a person can pick, or undefined for nothing and anything unknown. */
export function pickedEffortOf(value: unknown): ClawEffortProfile | undefined {
  return PICKABLE_EFFORTS.find((effort) => effort === value);
}

/** The effort stored on a user message. */
export function storedEffortOf(metadata: unknown): ClawEffortProfile | undefined {
  return typeof metadata === 'object' && metadata !== null
    ? pickedEffortOf((metadata as Record<string, unknown>)['effortProfile'])
    : undefined;
}

/** Runs `work`, and everything it starts, at the picked effort. */
export function runWithTurnEffort<T>(value: unknown, work: () => T): T {
  return effortStorage.run(
    { effort: pickedEffortOf(value), noticed: new Map(), sent: new Map() },
    work,
  );
}

/** Runs `work` in the current turn, or in a turn of its own (nothing picked) when it was started by none. */
export function withinTurnEffort<T>(work: () => T): T {
  return effortStorage.getStore() === undefined ? runWithTurnEffort(undefined, work) : work();
}

export function currentTurnEffort(): ClawEffortProfile | undefined {
  return effortStorage.getStore()?.effort;
}

/** A judge, a grader or an input reader gets the default level whatever the user picked. */
export function isFixedLowEffortCall(
  ledgerContext: TokenLedgerContext | undefined,
  workflow: string | undefined,
): boolean {
  return (
    ledgerContext === TokenLedgerContext.JUDGE ||
    (workflow !== undefined && FIXED_LOW_EFFORT_WORKFLOWS.includes(workflow))
  );
}

/** What was attached to the last call of this model in this turn; undefined when nothing was. */
export function sentEffortOf(provider: string, model: string): SentEffort | undefined {
  return effortStorage.getStore()?.sent.get(targetKey({ provider, model }));
}

/** The name a refused default level is remembered under. */
export function effortParameterName(value: string): string {
  return `${EFFORT_PARAMETER_PREFIX}${value}`;
}

/** Remembers, for the answer, that the model did not get the picked level. Instant with nothing to send is not news. */
export function noteEffort(
  target: EffortTarget,
  requested: ClawEffortProfile,
  applied: ClawEffortProfile | null,
): void {
  if (applied === requested || (requested === ClawEffortProfile.MINIMAL && applied === null)) {
    return;
  }
  effortStorage.getStore()?.noticed.set(targetKey(target), applied);
}

/**
 * The level this model gets for the pick. Low and above: the level itself or the nearest lower one. Instant: thinking
 * off where the model declares it, else its lowest level (an Ollama lane is already off). Null = send nothing.
 */
function appliedEffort(
  provider: string,
  requested: ClawEffortProfile,
  supported: readonly string[],
): ClawEffortProfile | null {
  if (requested !== ClawEffortProfile.MINIMAL) {
    const resolved = resolveEffort(requested, supported, 'effort');
    return resolved.resolutionKind === EffortResolutionKind.NATIVE
      ? resolved.resolvedProfile
      : null;
  }
  if (supported.includes(EFFORT_OFF_VALUE) || supported.includes('minimal')) return requested;
  if (OLLAMA_EFFORT_PROVIDERS.includes(provider)) return null;
  return (
    PICKABLE_EFFORTS.find((level) =>
      supported.includes(EFFORT_NATIVE_VALUE_BY_PROFILE.get(level) ?? ''),
    ) ?? null
  );
}

/** The word a level goes out as; Instant is `none` where the model does not list `minimal`. */
function wireValueOf(applied: ClawEffortProfile, supported: readonly string[]): string {
  const native = EFFORT_NATIVE_VALUE_BY_PROFILE.get(applied) ?? '';
  return applied === ClawEffortProfile.MINIMAL && !supported.includes(native)
    ? EFFORT_OFF_VALUE
    : native;
}

/** The levels a model can be given from the picker: Instant always, the others only when the catalog lists them. */
export function selectableEfforts(supported: readonly string[]): readonly ClawEffortProfile[] {
  return PICKABLE_EFFORTS.filter(
    (level) =>
      level === ClawEffortProfile.MINIMAL ||
      supported.includes(EFFORT_NATIVE_VALUE_BY_PROFILE.get(level) ?? ''),
  );
}

/** The same options with no effort on them. */
export function withoutEffortOptions(
  options: ExecutionOptions | undefined,
): ExecutionOptions | undefined {
  if (options?.effortProfile === undefined && options?.effortSupportedValues === undefined) {
    return options;
  }
  const rest: ExecutionOptions = { ...options };
  delete rest.effortProfile;
  delete rest.effortSupportedValues;
  return rest;
}

/**
 * The options of one model call: the level this model gets and the values it accepts, or neither. Anything other than
 * a picked level is noted for the answer; nobody asked for the default, so it is never noted.
 */
export function withResolvedEffort(
  target: EffortTarget,
  requested: ClawEffortProfile,
  supported: readonly string[],
  options: ExecutionOptions | undefined,
  byDefault: boolean,
): ExecutionOptions {
  const applied = appliedEffort(target.provider, requested, supported);
  if (!byDefault) noteEffort(target, requested, applied);
  effortStorage.getStore()?.sent.delete(targetKey(target));
  const rest: ExecutionOptions = {
    fastPathEnabled: false,
    applyShortResponseConstraint: false,
    ...withoutEffortOptions(options),
  };
  if (applied === null) return rest;
  effortStorage
    .getStore()
    ?.sent.set(targetKey(target), { value: wireValueOf(applied, supported), byDefault });
  return { ...rest, effortProfile: applied, effortSupportedValues: supported };
}

/** True when the provider refused the request over the effort field, so it can be resent without it. */
export function isEffortRejection(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const status = (error as Error & { upstreamStatus?: number }).upstreamStatus;
  return (
    status !== undefined &&
    EFFORT_REJECTION_STATUSES.includes(status) &&
    EFFORT_REJECTION_PATTERN.test(error.message)
  );
}

/** What an answer keeps when its model could not do the picked level. */
function noticeFor(scope: TurnEffortScope, key: string): Record<string, unknown> | undefined {
  return scope.noticed.has(key)
    ? { effortNotice: { requested: scope.effort, applied: scope.noticed.get(key) ?? null } }
    : undefined;
}

/**
 * What a new message keeps about effort: the user's turn keeps the picked level (the routed answer reads it back), an
 * answer keeps the notice when its model could not do that level. Every surface writes through here.
 */
export function withTurnEffortMetadata(data: CreateMessageData): CreateMessageData {
  const scope = effortStorage.getStore();
  if (scope?.effort === undefined) return data;
  const key = `${data.provider ?? ''}/${data.model ?? ''}`;
  const added = data.role === 'USER' ? { effortProfile: scope.effort } : noticeFor(scope, key);
  if (added === undefined) return data;
  const base = typeof data.metadata === 'object' ? (data.metadata as object | null) : null;
  return { ...data, metadata: { ...base, ...added } as Prisma.InputJsonValue };
}
