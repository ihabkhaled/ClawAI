import { AsyncLocalStorage } from 'node:async_hooks';

import { ClawEffortProfile, EffortResolutionKind, TokenLedgerContext } from '@claw/shared-types';
import { resolveEffort } from '@claw/shared-utilities';

import {
  DEFAULT_TURN_EFFORT,
  EFFORT_FIELD_PATTERN,
  EFFORT_NATIVE_VALUE_BY_PROFILE,
  EFFORT_OFF_VALUE,
  EFFORT_PARAMETER_PREFIX,
  EFFORT_REFUSED_VALUE_PREFIXES,
  EFFORT_REJECTION_PATTERN,
  EFFORT_REJECTION_STATUSES,
  EFFORT_VALUE_QUOTES,
  FIXED_LOW_EFFORT_WORKFLOWS,
  OLLAMA_EFFORT_PROVIDERS,
  PICKABLE_EFFORTS,
} from '../constants/turn-effort.constants';
import type { CreateMessageData } from '../types/chat-messages.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { EffortTarget, SentEffort, TurnEffortScope } from '../types/turn-effort.types';
import type { InputJsonValue } from '../../../common/types/database-json.types';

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

/** The lowest level a person can pick that the model lists. */
function lowestListedEffort(supported: readonly string[]): ClawEffortProfile | undefined {
  return PICKABLE_EFFORTS.find((level) =>
    supported.includes(EFFORT_NATIVE_VALUE_BY_PROFILE.get(level) ?? ''),
  );
}

/**
 * The level this model gets for the pick. Low and above: the level itself or the nearest lower one, and when the model
 * has nothing that low, its lowest (sending nothing would leave a provider default that thinks more). Instant: thinking
 * off where the model declares it, else its lowest level (an Ollama lane is already off). Null = send nothing.
 */
function appliedEffort(
  provider: string,
  requested: ClawEffortProfile,
  supported: readonly string[],
): ClawEffortProfile | null {
  if (requested !== ClawEffortProfile.MINIMAL) {
    const resolved = resolveEffort(requested, supported, 'effort');
    if (resolved.resolutionKind === EffortResolutionKind.NATIVE) return resolved.resolvedProfile;
    return (
      lowestListedEffort(supported) ??
      (supported.includes(EFFORT_OFF_VALUE) ? ClawEffortProfile.MINIMAL : null)
    );
  }
  if (supported.includes(EFFORT_OFF_VALUE) || supported.includes('minimal')) return requested;
  if (OLLAMA_EFFORT_PROVIDERS.includes(provider)) return null;
  return lowestListedEffort(supported) ?? null;
}

/** Where a wire value sits, lowest first; "off" is under every level, an unknown word under nothing. */
function effortRank(value: string): number {
  if (value === EFFORT_OFF_VALUE) return -1;
  const rank = PICKABLE_EFFORTS.findIndex(
    (level) => EFFORT_NATIVE_VALUE_BY_PROFILE.get(level) === value,
  );
  return rank === -1 ? PICKABLE_EFFORTS.length : rank;
}

/** The listed values under a refused one: what a resend may still try. */
export function effortValuesBelow(
  supported: readonly string[],
  refused: string | undefined,
): readonly string[] {
  return refused === undefined
    ? supported
    : supported.filter((value) => effortRank(value) < effortRank(refused));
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

/** The level each pick really sends to a model with these values (null = nothing), for the picker to show. */
export function sentLevelsByPick(
  provider: string,
  supported: readonly string[],
): Partial<Record<ClawEffortProfile, ClawEffortProfile | null>> {
  return Object.fromEntries(
    PICKABLE_EFFORTS.map((level) => [level, appliedEffort(provider, level, supported)]),
  );
}

/** The level a model gets when nothing is picked (null = nothing is sent). */
export function defaultSentLevel(
  provider: string,
  supported: readonly string[],
): ClawEffortProfile | null {
  return appliedEffort(provider, DEFAULT_TURN_EFFORT, supported);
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

/** The word a call nobody picked a level for sends to a model with these values; undefined to send none. */
export function defaultEffortWord(
  provider: string,
  supported: readonly string[],
): string | undefined {
  const applied = appliedEffort(provider, DEFAULT_TURN_EFFORT, supported);
  return applied === null ? undefined : wireValueOf(applied, supported);
}

function namesRefusedValue(text: string, value: string): boolean {
  const lower = text.toLowerCase();
  return EFFORT_REFUSED_VALUE_PREFIXES.some((prefix) =>
    EFFORT_VALUE_QUOTES.some((quote) => lower.includes(`${prefix}${quote}${value}${quote}`)),
  );
}

/**
 * True when the provider refused the request over the effort field, so it can be resent with less. The message is read
 * first; the raw body only for the field's name or the refused word, because some shapes carry neither in a message.
 */
export function isEffortRejection(error: unknown, sentValue?: string): boolean {
  if (!(error instanceof Error)) return false;
  const { upstreamStatus, upstreamDetail = '' } = error as Error & {
    upstreamStatus?: number;
    upstreamDetail?: string;
  };
  return (
    upstreamStatus !== undefined &&
    EFFORT_REJECTION_STATUSES.includes(upstreamStatus) &&
    (EFFORT_REJECTION_PATTERN.test(error.message) ||
      EFFORT_FIELD_PATTERN.test(upstreamDetail) ||
      (sentValue !== undefined &&
        namesRefusedValue(`${error.message} ${upstreamDetail}`, sentValue)))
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
  return { ...data, metadata: { ...base, ...added } as InputJsonValue };
}
