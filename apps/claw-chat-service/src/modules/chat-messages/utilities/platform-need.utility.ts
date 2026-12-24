import { createHash } from 'node:crypto';

import {
  PLATFORM_CJK_CHARACTER,
  PLATFORM_CUE_WORDS,
  PLATFORM_LETTER,
  PLATFORM_NEED_MAX_CANDIDATES_IN_PROMPT,
  PLATFORM_NEED_MIN_TEXT_CHARS,
  PLATFORM_NEED_PREVIOUS_EXCERPT_CHARS,
  PLATFORM_NEED_SYSTEM_PROMPT,
  PLATFORM_NEED_USER_EXCERPT_CHARS,
  PLATFORM_NOT_CONNECTED_REASON,
  PLATFORM_RISK_ORDER,
  PLATFORM_VERDICT_SCHEMA,
} from '../constants/platform-need.constants';
import type {
  PlatformCandidate,
  PlatformVerdict,
  TurnMessage,
  TurnTexts,
} from '../types/plugin-connect.types';
import type { ResolvedPluginTool } from '../types/plugin-tools.types';
import { namesProduct } from './platform-names.utility';

/** A short digest of a message's words, so an edit of the same message is a different decision. */
export function textHashOf(text: string): string {
  return createHash('sha256').update(text.trim()).digest('hex').slice(0, 16);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function cueRegExp(): RegExp {
  // oxlint-disable-next-line security/detect-non-literal-regexp -- built only from the literal cue list, each cue escaped, never from user input
  return new RegExp(PLATFORM_CUE_WORDS.map(cueExpression).join('|'), 'iu');
}

/** A cue is matched at a word start; a short Latin cue ("my", "mi") must also be a whole word. */
function cueExpression(cue: string): string {
  const escaped = escapeRegExp(cue);
  if (PLATFORM_CJK_CHARACTER.test(cue)) return escaped;
  const latinShort = cue.length <= 3 && /^[\p{Script=Latin}]+$/u.test(cue);
  return latinShort
    ? `(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`
    : `(?<![\\p{L}\\p{N}])${escaped}`;
}

/**
 * Whether the planner should even be asked. A recall net, not a decision: it spares a model call for "thanks"
 * and "write me a poem", and the planner decides. Always false without candidates or for a message too short to
 * name a task. True when a platform's own name appears or a generic "my data / an action in it" cue does.
 */
export function mightNeedPlatform(text: string, candidates: readonly PlatformCandidate[]): boolean {
  const trimmed = text.trim();
  if (candidates.length === 0 || trimmed.length < PLATFORM_NEED_MIN_TEXT_CHARS) return false;
  if ((trimmed.match(PLATFORM_LETTER)?.length ?? 0) < 3) return false;
  const folded = trimmed.toLocaleLowerCase();
  return (
    cueRegExp().test(folded) ||
    candidates.some(
      (candidate) =>
        namesProduct(folded, candidate.name) ||
        [candidate.name, candidate.slug.replaceAll('-', ' ')].some(
          (name) => name.length >= 3 && folded.includes(name.toLocaleLowerCase()),
        ),
    )
  );
}

function clip(text: string, max: number): string {
  const flat = text.replaceAll(/\s+/gu, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max)}...`;
}

/** The one prompt the planner gets: rules, the platforms and the message (with the turn before it, for a short follow-up). */
export function buildPlatformNeedPrompt(args: {
  text: string;
  previousText: string;
  previousPlatforms: readonly string[];
  candidates: readonly PlatformCandidate[];
}): string {
  const list = args.candidates
    .slice(0, PLATFORM_NEED_MAX_CANDIDATES_IN_PROMPT)
    .map(
      (candidate) =>
        `- ${candidate.slug} | ${clip(candidate.name, 60)} | ${candidate.connected ? 'connected' : 'not connected'} | ${clip(candidate.summary, 140)}`,
    )
    .join('\n');
  return [
    PLATFORM_NEED_SYSTEM_PROMPT,
    '',
    'Platforms (slug | name | state | what it does):',
    list,
    '',
    args.previousText.length === 0
      ? ''
      : `Message before (context only): ${clip(args.previousText, PLATFORM_NEED_PREVIOUS_EXCERPT_CHARS)}`,
    args.previousPlatforms.length === 0
      ? ''
      : `The answer before used: ${args.previousPlatforms.join(', ')}. When the message continues, repeats or confirms that work, use them again.`,
    `User message: ${clip(args.text, PLATFORM_NEED_USER_EXCERPT_CHARS)}`,
  ]
    .filter((line, index, all) => line.length > 0 || all[index - 1] !== '')
    .join('\n');
}

/** Reads the planner's JSON. Null when it is not a usable verdict, so the next planner model is tried. */
export function parsePlatformVerdict(raw: string): PlatformVerdict | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = PLATFORM_VERDICT_SCHEMA.safeParse(JSON.parse(raw.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * The planner's words held to the list it was given: connected slugs to use (at most `max`), and one
 * unconnected slug to connect. A slug it invented, a connected one named as "connect" and an unconnected one
 * named as "use" are dropped, so a hostile message cannot name a platform that was never offered.
 */
export function guardPlatformVerdict(
  verdict: PlatformVerdict,
  candidates: readonly PlatformCandidate[],
  max: number,
): { use: PlatformCandidate[]; connect: PlatformCandidate | null } {
  const bySlug = new Map(candidates.map((candidate) => [candidate.slug, candidate]));
  const use: PlatformCandidate[] = [];
  for (const slug of verdict.use) {
    const candidate = bySlug.get(slug);
    if (
      candidate?.connected === true &&
      candidate.installId !== undefined &&
      !use.includes(candidate)
    ) {
      use.push(candidate);
    }
    if (use.length >= max) break;
  }
  const wanted = verdict.connect === null ? undefined : bySlug.get(verdict.connect);
  return { use, connect: wanted !== undefined && !wanted.connected ? wanted : null };
}

/** The tools of platforms chosen from the message: READ first, then the rest in their own order, at most `max`. */
export function capPlatformTools(
  tools: readonly ResolvedPluginTool[],
  max: number,
): ResolvedPluginTool[] {
  return tools
    .map((tool, index) => ({ tool, index }))
    .sort(
      (left, right) =>
        (PLATFORM_RISK_ORDER[left.tool.riskLevel] ?? 1) -
          (PLATFORM_RISK_ORDER[right.tool.riskLevel] ?? 1) || left.index - right.index,
    )
    .slice(0, max)
    .map((entry) => entry.tool);
}

/**
 * What the model is told when the platform its answer needed is not connected: say so plainly, answer without
 * it, and never claim to have read or changed anything there. Built from the curated slug and a code, never from
 * the user's or a tool's text.
 */
export function platformNoticeInstruction(
  notices: ReadonlyArray<{ code: string; pluginSlug?: string | undefined }>,
): string {
  return notices
    .flatMap((notice) => {
      const reason = PLATFORM_NOT_CONNECTED_REASON[notice.code];
      return reason === undefined || notice.pluginSlug === undefined
        ? []
        : [
            `The user's request needs the platform "${notice.pluginSlug}", which the user ${reason}. You cannot reach it. Tell the user so in one short sentence, then answer as well as you can without it. Never claim you read or changed anything there.`,
          ];
    })
    .join('\n');
}

/** The latest user message of a window, and the non-empty message right before it (for a short follow-up). */
export function latestTurnTexts(messages: readonly TurnMessage[]): TurnTexts {
  const index = messages.map((message) => message.role).lastIndexOf('USER');
  const latest = index < 0 ? undefined : messages.at(index);
  if (latest === undefined) {
    return { id: undefined, text: '', previousText: '', previousPlatforms: [] };
  }
  const before = messages
    .slice(0, index)
    .reverse()
    .find((message) => message.content.trim().length > 0);
  return {
    id: latest.id,
    text: latest.content,
    previousText: before?.content ?? '',
    previousPlatforms: platformsOfLastAnswer(messages.slice(0, index)),
  };
}

/** The platform slugs whose tools the last answer ran or asked for, read from its stored calls. */
export function platformsOfLastAnswer(
  messages: readonly Pick<TurnMessage, 'role' | 'metadata'>[],
): string[] {
  const meta = [...messages].reverse().find((message) => message.role === 'ASSISTANT')?.metadata;
  const calls: unknown =
    typeof meta === 'object' && meta !== null ? Reflect.get(meta, 'pluginCalls') : undefined;
  if (!Array.isArray(calls)) return [];
  const slugs = calls.flatMap((call: unknown) => {
    const slug: unknown =
      typeof call === 'object' && call !== null ? Reflect.get(call, 'pluginSlug') : undefined;
    return typeof slug === 'string' ? [slug] : [];
  });
  return [...new Set(slugs)];
}
