import { MemoryTextOrigin } from '../../../common/enums/memory-text-origin.enum';
import {
  DEEP_RESEARCH_METADATA_KEY,
  DEEP_RESEARCH_SUMMARY_MESSAGE_TYPE,
} from '../constants/deep-research.constants';
import {
  PLUGIN_OUTSIDE_TEXT_KEYS,
  PLUGIN_TAINT_METADATA_KEY,
} from '../constants/plugin-tools.constants';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { PluginCallRecord, PluginTaint } from '../types/plugin-tools.types';
import { platformChangeMayHaveRun, platformReadFailed } from './platform-change.utility';

function isNonEmpty(value: unknown): boolean {
  if (value === true) return true;
  return Array.isArray(value)
    ? value.length > 0
    : typeof value === 'object' && value !== null && Object.keys(value).length > 0;
}

/** A list that may be missing on a partly built context counts as empty. */
function hasItems(list: readonly unknown[] | undefined): boolean {
  return (list?.length ?? 0) > 0;
}

/** True when search-first put web results in that answer's prompt (a stored `searchFirst` that did not apply says no). */
function appliedSearchFirst(value: unknown): boolean {
  return typeof value === 'object' && value !== null && Reflect.get(value, 'applied') === true;
}

/**
 * True for an answer whose own metadata proves it is built from text the user did not write although it carries no
 * marker: a deep research report or its summary (rows written before the marker existed), or an answer to a turn that
 * had files (whatever the next turn re-reads, a 13th file or one that was not delivered still went into the answer).
 */
function builtFromKnownOutsideSource(metadata: object): boolean {
  return (
    isNonEmpty(Reflect.get(metadata, DEEP_RESEARCH_METADATA_KEY)) ||
    Reflect.get(metadata, 'type') === DEEP_RESEARCH_SUMMARY_MESSAGE_TYPE ||
    isNonEmpty(Reflect.get(metadata, 'fileIds'))
  );
}

/**
 * True when a stored assistant message says outside text went into it: a tool ran, evidence or a transcript was used,
 * its run raised the taint flag (`outsideTextUsed`, every lab and every answer built from files or links), search-first
 * applied, or it is a deep research report, its summary, or an answer to a turn with files.
 */
export function usedOutsideText(metadata: unknown): boolean {
  return (
    typeof metadata === 'object' &&
    metadata !== null &&
    (PLUGIN_OUTSIDE_TEXT_KEYS.some((key) => isNonEmpty(Reflect.get(metadata, key))) ||
      appliedSearchFirst(Reflect.get(metadata, 'searchFirst')) ||
      builtFromKnownOutsideSource(metadata))
  );
}

/** A clean flag for one new run. Built with the context, so every copy of that context shares it. */
export function newPluginTaint(): PluginTaint {
  return { tainted: false, calls: [] };
}

/** The flag a context carries, or a new clean one for a context built without it. */
export function taintFlagOf(context: AssembledContext): PluginTaint {
  return context.pluginTaint ?? newPluginTaint();
}

/**
 * Raises the run's flag (it is never lowered) and returns the context that carries it. A context built with no flag
 * (a hand-built one) gets one; every later copy of the returned context shares it.
 */
export function raiseTaint(context: AssembledContext): AssembledContext {
  const flag = taintFlagOf(context);
  flag.tainted = true;
  return context.pluginTaint === flag ? context : { ...context, pluginTaint: flag };
}

/** Raises the flag the context already carries; a context with none has no run to tell. */
export function markTainted(context: AssembledContext): void {
  if (context.pluginTaint !== undefined) context.pluginTaint.tainted = true;
}

/** Keeps what a loop ran on the run's flag, for the stored answer of a lab. */
export function recordPluginCalls(
  context: AssembledContext,
  records: readonly PluginCallRecord[],
): void {
  if (context.pluginTaint === undefined) return;
  context.pluginTaint.platformTurn = true;
  context.pluginTaint.calls.push(...records);
}

/** True when an answer's own text came from a tool result or from search results (so what follows it is tainted too). */
export function taintedByResponse(response: LlmResponse): boolean {
  return hasItems(response.pluginCalls) || appliedSearchFirst(response.searchFirst);
}

/**
 * The marker for one stored chat answer on the agent engine, which the client keeps: the turn started with text the
 * user did not write (files, links, search, apps, an earlier such answer), or the answer's own tools brought some.
 * An agent run's TOOL rows are judged by the client's rule (`toolRowsHoldOutsideText`, over the whole thread), so the
 * user's own reads, edits and commands do not mark. Of the memories only one stored as `OUTSIDE` marks; one of
 * unknown origin, a context pack item or another chat does not mark by itself. Empty for a clean answer.
 */
export function outsideTextMetaPart(
  context: AssembledContext,
  response: LlmResponse,
  toolRowsOutside: boolean,
): Record<string, unknown> {
  const judged: AssembledContext = {
    ...context,
    threadMessages: (context.threadMessages ?? []).filter((message) => message.role !== 'TOOL'),
    // Only a memory known to come from outside counts: unknown stays unknown.
    memories: (context.memories ?? []).filter(
      (memory) => memory.textOrigin === MemoryTextOrigin.OUTSIDE,
    ),
    contextPackItems: [],
    crossThread: { ...context.crossThread, selections: [] },
  };
  return toolRowsOutside || startsTainted(judged) || taintedByResponse(response)
    ? { [PLUGIN_TAINT_METADATA_KEY]: true }
    : {};
}

/** The stored part a lab adds to its answer: what ran, and the marker the next turn reads. Empty for a clean run. */
export function taintMetaPart(context: AssembledContext | undefined): Record<string, unknown> {
  const flag = context?.pluginTaint;
  if (flag === undefined) return {};
  return {
    ...(flag.calls.length === 0 ? {} : { pluginCalls: flag.calls }),
    ...(flag.tainted ? { [PLUGIN_TAINT_METADATA_KEY]: true } : {}),
    ...(flag.platformTurn === true && !platformChangeMayHaveRun(flag.calls)
      ? { platformNoChange: true }
      : {}),
    ...(platformReadFailed(flag.calls) ? { platformReadFailed: true } : {}),
  };
}

/**
 * True when text the user did not write is already in the turn before any tool ran: web or search evidence, an attached
 * file, a link's transcript, retrieved memories, context pack items, remembered image descriptions, or an earlier
 * answer that itself used a plugin, research or search-first, or the run's taint flag was raised (a tool ran in an
 * earlier step, search results went into a prompt). Such text can carry an instruction aimed at the model, so every
 * change this turn asks again, as it does after a tool result (the taint rule).
 *
 * Sources whose provenance this service cannot tell (a memory may have been extracted from an answer, a pack item
 * saved from a chat, an image described by a helper) count as outside text: unknown means tainted.
 */
export function startsTainted(context: AssembledContext): boolean {
  return (
    context.pluginTaint?.tainted === true ||
    hasItems(context.researchEvidence) ||
    hasItems(context.researchToolsUsed) ||
    context.researchGroundingInjected === true ||
    context.researchValidation !== undefined ||
    hasItems(context.fileContents) ||
    (context.requestedAttachmentCount ?? 0) > 0 ||
    hasItems(context.earlierFileIds) ||
    hasItems(context.oversizedFiles) ||
    hasItems(context.linkedMediaFileIds) ||
    (context.mediaLinkEvidence ?? '').length > 0 ||
    hasItems(context.workspaceCitations) ||
    hasItems(context.crossThread?.selections) ||
    hasItems(context.memories) ||
    hasItems(context.contextPackItems) ||
    hasItems(context.rememberedImages) ||
    (context.threadMessages ?? []).some(
      (message) =>
        // A TOOL row is what an agent run read or did: a file, a page, a command's output.
        message.role === 'TOOL' ||
        (message.role === 'ASSISTANT' && usedOutsideText(message.metadata)),
    )
  );
}
