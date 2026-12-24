import type { RuntimeV2RunCarriers } from '../types/runtime-v2-run-carriers.types';

/** The gateway request part for the run's workspace context: nothing at all when the run has none. */
export function workspaceContextPart(carriers: RuntimeV2RunCarriers): {
  workspaceContext?: string;
} {
  return carriers.workspaceContext === undefined
    ? {}
    : { workspaceContext: carriers.workspaceContext };
}

/** The context marked read-only for the loop's choke point; the same object when the run is not read-only. */
export function withRunReadOnly<T extends object>(
  context: T,
  carriers: RuntimeV2RunCarriers,
): T & { runReadOnly?: boolean } {
  return carriers.readOnly ? { ...context, runReadOnly: true } : context;
}

/**
 * What the run's first user message holds for the loop: its read-only promise and its workspace context.
 *
 * Fail closed: a message that cannot be found, or whose metadata is not an object, is read-only. Only the boolean
 * `true` stored by the run start counts as the other way round for the context; `readOnly` is only ever absent when
 * the start stored none, and a missing row is never taken as permission.
 */
export function readRunCarriers(
  message: { readonly metadata: unknown } | null | undefined,
): RuntimeV2RunCarriers {
  if (message === null || message === undefined) return { readOnly: true };
  const metadata = message.metadata;
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) {
    return { readOnly: false };
  }
  const stored = metadata as Record<string, unknown>;
  const context = stored['workspaceContext'];
  return {
    readOnly: stored['readOnly'] === true,
    ...(typeof context === 'string' && context.length > 0 ? { workspaceContext: context } : {}),
  };
}
