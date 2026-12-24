import { ModelKind } from '../../../generated/prisma';
import {
  GEMINI_CHAT_METHOD,
  GEMINI_DECISION_METHOD,
  GEMINI_EMBEDDING_METHODS,
} from '../constants/gemini-model-kind.constants';

/**
 * What Google says a Gemini model is, from its `supportedGenerationMethods`.
 * `CHAT` means "no objection from the method list": a chat-capable model, or
 * an unreadable native list (so an outage cannot hide real chat models). The
 * id-based classifier still applies on top of this at write time.
 * Embedding methods mean EMBEDDING; `createDecision` alone means DECISION; anything else
 * (aqa's `generateAnswer`, Imagen `predict`) is TOOL, and sync then lets the id rules and the
 * shared media tables turn Imagen and Veo into IMAGE and VIDEO. None is reachable as a chat model.
 */
export function classifyGeminiModelKind(methods: readonly string[] | undefined): ModelKind {
  const chatOrUnknown =
    methods === undefined || methods.length === 0 || methods.includes(GEMINI_CHAT_METHOD);
  const embeds = methods?.some((method) => GEMINI_EMBEDDING_METHODS.includes(method)) ?? false;
  if (chatOrUnknown) return ModelKind.CHAT;
  if (embeds) return ModelKind.EMBEDDING;
  return methods?.includes(GEMINI_DECISION_METHOD) === true ? ModelKind.DECISION : ModelKind.TOOL;
}

/**
 * Why `classifyGeminiModelKind` said non-CHAT, quoting Google's own method
 * list so an admin sees the evidence (`gemini-decision-1`: "Google lists only:
 * createDecision"). Undefined for a chat model.
 */
export function geminiKindReason(methods: readonly string[] | undefined): string | undefined {
  return classifyGeminiModelKind(methods) === ModelKind.CHAT
    ? undefined
    : `Google lists only: ${(methods ?? []).join(', ')}`;
}

/** Narrows Google's untyped `supportedGenerationMethods` to strings. */
export function readGenerationMethods(value: unknown): string[] | undefined {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : undefined;
}
