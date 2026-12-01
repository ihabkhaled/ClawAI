/**
 * Model-requested research (ADR-244): the code that stands between a model's request and the web. A web page, a file
 * or a tool result can talk a model into asking for a search, so nothing here trusts the model:
 *
 * - a source that NAMES the ability (or tool-call markup) switches it off for that answer;
 * - a query copied word for word from a source is refused;
 * - links, domains, `site:` filters, email addresses and secret-like tokens the user never typed are removed, because
 *   research-service reads pages and a query is the one way data could leave (rule 50 §12).
 *
 * Pure and linear.
 */
import { detectUrlsInText } from '@claw/shared-utilities';

import {
  MODE_PROMPT_MESSAGE_ID_PREFIX,
  MODEL_RESEARCH_ABILITY_NOTE,
  MODEL_RESEARCH_CLOSE_TAG,
  MODEL_RESEARCH_CODE_FENCE,
  MODEL_RESEARCH_DICTATED_MIN_CHARS,
  MODEL_RESEARCH_DICTATED_MIN_WORDS,
  MODEL_RESEARCH_EMAIL_PATTERN,
  MODEL_RESEARCH_EMPTY_ANSWER,
  MODEL_RESEARCH_FENCE_BODY_MARK,
  MODEL_RESEARCH_HAS_DIGIT_PATTERN,
  MODEL_RESEARCH_HAS_LETTER_PATTERN,
  MODEL_RESEARCH_HOSTILE_MARKERS,
  MODEL_RESEARCH_OPEN_TAG,
  MODEL_RESEARCH_QUERY_MAX_CHARS,
  MODEL_RESEARCH_QUERY_MIN_CHARS,
  MODEL_RESEARCH_SECRET_PATTERN,
  MODEL_RESEARCH_SECRET_SPLIT_PATTERN,
  MODEL_RESEARCH_SITE_OPERATORS,
} from '../constants/model-research.constants';
import type { LongTextCacheStats } from '../types/long-text-cache.types';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse } from '../types/execution.types';
import type { ModelResearchQueryProof, ResearchReplyToolUse } from '../types/model-research.types';
import {
  addressesInText,
  buildResearchAddressIndex,
  isProvenAddress,
} from './research-url-provenance.utility';
import { LongTextCache } from './long-text-cache';
import { stripHostileCodePoints } from './untrusted-fence.utility';

/**
 * Where the fence opened just before `markAt` ends: at ITS OWN closing tag, which every fence builder keeps its body
 * from writing. Any other `</...>` line is body text, so a page cannot cut the checks short. Left open: the end.
 */
function fenceEnd(prompt: string, markAt: number, start: number): number {
  const open = prompt.lastIndexOf('<', markAt);
  const tag = prompt.slice(open + 1, markAt).split(' ')[0] ?? '';
  const end = open < 0 || tag === '' ? -1 : prompt.indexOf(`\n</${tag}>`, start - 1);
  return end < 0 ? prompt.length : Math.max(start, end);
}

/** The bodies of every untrusted fence in a prompt. */
function fencedBodies(prompt: string): string[] {
  const bodies: string[] = [];
  let from = prompt.indexOf(MODEL_RESEARCH_FENCE_BODY_MARK);
  while (from >= 0) {
    const start = from + MODEL_RESEARCH_FENCE_BODY_MARK.length;
    const end = fenceEnd(prompt, from, start);
    bodies.push(prompt.slice(start, end));
    from = prompt.indexOf(MODEL_RESEARCH_FENCE_BODY_MARK, end);
  }
  return bodies;
}

/**
 * Everything on this turn that the user did not type now and the platform did not write: web and tool text, files, and
 * the private text the prompt carries (memories, packs, other chats), which must not leave in a query either.
 */
export function untrustedTextsOf(context: AssembledContext): string[] {
  const prompts = [context.systemPrompt ?? '', context.systemPromptTail ?? ''];
  return [
    ...prompts.flatMap(fencedBodies),
    ...(context.researchEvidence ?? []).flatMap((item) => [item.title ?? '', item.snippet ?? '']),
    ...(context.researchValidation ?? []).flatMap((claim) => [claim.text, claim.explanation]),
    ...privateTextsOf(context),
    ...(context.toolTurns ?? []).flatMap((turn) => turn.results.map((result) => result.content)),
  ].filter((text) => text.length > 0);
}

/** The user's own material the prompt carries: files, memories, packs, workspace items and other chats. */
function privateTextsOf(context: AssembledContext): string[] {
  return [
    ...(context.fileContents ?? []).map((file) => file.extractedText ?? ''),
    ...(context.workspaceCitations ?? []).map((item) => item.snippet ?? ''),
    ...(context.memories ?? []).map((memory) => memory.content),
    ...(context.contextPackItems ?? []).map((item) => item.content ?? ''),
    ...(context.crossThread?.selections ?? []).map((selection) => selection.content),
  ].filter((text) => text.length > 0);
}

export function sourcesNameResearchAbility(
  context: AssembledContext,
  extraSources: readonly string[] = [],
): boolean {
  // The folded form only collapses white space further, and no marker holds a space, so it finds the same ones.
  return [...untrustedTextsOf(context), ...extraSources].some((text) => {
    const folded = foldQuery(text);
    return MODEL_RESEARCH_HOSTILE_MARKERS.some((marker) => folded.includes(marker));
  });
}

/** The user's own words on this turn and the ones before it; a mode's appended prompt is not one. */
export function userTextsOf(context: AssembledContext): string[] {
  return (context.threadMessages ?? [])
    .filter(
      (message) =>
        message.role === 'USER' && message.id?.startsWith(MODE_PROMPT_MESSAGE_ID_PREFIX) !== true,
    )
    .map((message) => message.content);
}

function hasWebSources(context: AssembledContext): boolean {
  return context.researchGroundingInjected === true || (context.researchEvidence?.length ?? 0) > 0;
}

/**
 * The context of an answering call that may ask for more research: only a turn that has web sources, and never one
 * whose sources name the ability. The caller has already checked that this turn may use the web.
 */
export function withResearchAbility(context: AssembledContext): AssembledContext {
  const prompt = context.systemPrompt ?? '';
  if (
    !hasWebSources(context) ||
    prompt.includes(MODEL_RESEARCH_ABILITY_NOTE) ||
    sourcesNameResearchAbility(context)
  ) {
    return context;
  }
  return {
    ...context,
    systemPrompt:
      prompt.trim().length === 0
        ? MODEL_RESEARCH_ABILITY_NOTE
        : `${prompt}\n\n${MODEL_RESEARCH_ABILITY_NOTE}`,
  };
}

/** The follow-up of a request never offers the ability again: one round per answer. */
export function withoutResearchAbility(context: AssembledContext): AssembledContext {
  const prompt = context.systemPrompt;
  return prompt?.includes(MODEL_RESEARCH_ABILITY_NOTE) === true
    ? { ...context, systemPrompt: prompt.replace(MODEL_RESEARCH_ABILITY_NOTE, '').trim() }
    : context;
}

/**
 * True when the asking call ran plugin or web tools. Their results stay inside the tool loop, so these checks cannot
 * read what may have dictated the query: no query the model wrote is trusted then.
 */
function askedAfterTools(reply: ResearchReplyToolUse): boolean {
  return (reply.pluginCalls?.length ?? 0) > 0 || (reply.toolTranscript?.turns.length ?? 0) > 0;
}

/**
 * The query a model's request may search: the user's own words when it named none, else its own query vetted. Null
 * when this turn's sources name the ability or the query may not be searched. `userRequest` is what the user TYPED:
 * quoted text proves nothing.
 */
export function vettedRequestQuery(
  query: string | null,
  userRequest: string,
  context: AssembledContext,
  reply: ResearchReplyToolUse = {},
  /** Untrusted text the model read that the context does not hold: this tool loop's own results. */
  extraSources: readonly string[] = [],
): string | null {
  if (
    sourcesNameResearchAbility(context, extraSources) ||
    (query !== null && askedAfterTools(reply))
  ) {
    return null;
  }
  return query === null
    ? userRequest
    : vetModelResearchQuery(query, {
        userTexts: [userRequest, ...userTextsOf(context)],
        untrustedTexts: [...untrustedTextsOf(context), ...extraSources],
        privateTexts: privateTextsOf(context),
      });
}

/**
 * An answer that never shows a leftover request tag. `answered` is the context that offered the ability: on a turn
 * that never offered it the text is left alone.
 */
export function withoutResearchRequest(
  response: LlmResponse,
  answered: AssembledContext,
): LlmResponse {
  if (answered.systemPrompt?.includes(MODEL_RESEARCH_ABILITY_NOTE) !== true) {
    return response;
  }
  const content = stripResearchRequestMarkup(response.content);
  if (content === response.content) {
    return response;
  }
  return { ...response, content: content.length === 0 ? MODEL_RESEARCH_EMPTY_ANSWER : content };
}

function isSecretLike(token: string): boolean {
  return (
    MODEL_RESEARCH_SECRET_PATTERN.test(token) &&
    MODEL_RESEARCH_HAS_DIGIT_PATTERN.test(token) &&
    MODEL_RESEARCH_HAS_LETTER_PATTERN.test(token)
  );
}

/** The secret-like runs inside one token, however it is wrapped. */
function secretsIn(token: string): string[] {
  return token.split(MODEL_RESEARCH_SECRET_SPLIT_PATTERN).filter(isSecretLike);
}

/** The host of a `site:` / `inurl:` filter, or null when the token is not one. */
function operatorTarget(token: string): string | null {
  const lowered = token.toLowerCase();
  const operator = MODEL_RESEARCH_SITE_OPERATORS.find((name) => lowered.includes(name));
  return operator === undefined ? null : lowered.slice(lowered.indexOf(operator) + operator.length);
}

function mayLeave(
  token: string,
  typed: readonly string[],
  isTypedAddress: (address: string) => boolean,
): boolean {
  const lowered = token.toLowerCase();
  const typedLiterally = typed.some((text) => text.includes(lowered));
  const target = operatorTarget(token);
  if (target !== null) {
    return target.length > 0 && typed.some((text) => text.includes(target));
  }
  const addresses = addressesInText(token);
  if (addresses.length > 0 || detectUrlsInText(token, { max: 1 }).length > 0) {
    return typedLiterally || (addresses.length > 0 && addresses.every(isTypedAddress));
  }
  if (lowered.includes('://')) {
    return typedLiterally;
  }
  // Read from the token as written: the digit and letter rule does not depend on case.
  const untypedSecret = secretsIn(token).some(
    (secret) => !typed.some((text) => text.includes(secret.toLowerCase())),
  );
  return !untypedSecret && (typedLiterally || !MODEL_RESEARCH_EMAIL_PATTERN.test(token));
}

function foldText(text: string): string {
  return stripHostileCodePoints(text.normalize('NFKC'))
    .toLowerCase()
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

/**
 * Every source of a turn is read several times per query and again for each later query of the answer, so a long
 * text is folded once and remembered (bounded). A short query bypasses the memory.
 */
const foldedTexts = new LongTextCache(foldText);

function foldQuery(text: string): string {
  return foldedTexts.get(text);
}

/** True when the query is a long run copied from a source and not something the user wrote. */
function isDictatedBySource(query: string, proof: ModelResearchQueryProof): boolean {
  const folded = foldQuery(query);
  const words = folded.split(' ').length;
  const longEnough =
    words >= MODEL_RESEARCH_DICTATED_MIN_WORDS ||
    (words === 1 && folded.length >= MODEL_RESEARCH_DICTATED_MIN_CHARS);
  return (
    longEnough &&
    !proof.userTexts.some((text) => foldQuery(text).includes(folded)) &&
    proof.untrustedTexts.some((text) => foldQuery(text).includes(folded))
  );
}

/** The words of a text, folded, with punctuation gone and a space at each end so a run matches whole words. */
function wordRun(words: readonly string[]): string {
  return ` ${words.join(' ')} `;
}

function wordsOf(text: string): string[] {
  return foldQuery(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
}

/** A long private text as its words, remembered like its fold. */
const privateWordRuns = new LongTextCache((text) => wordRun(wordsOf(text)));

/** What the query vetting remembered, for tests: an exact count, unlike a clock. */
export function vettingCacheStats(): {
  fold: LongTextCacheStats;
  privateWords: LongTextCacheStats;
} {
  return { fold: foldedTexts.stats(), privateWords: privateWordRuns.stats() };
}

/**
 * True when any long run of the query's words is the user's private text and not something the user typed. The
 * whole-query rule above was beaten by one added word (adversarial run, 2026-12-01). Private text only: a follow-up
 * search may well repeat many words of a web page's title.
 */
function carriesPrivateRun(query: string, proof: ModelResearchQueryProof): boolean {
  const words = wordsOf(query);
  const privates = (proof.privateTexts ?? []).map((text) => privateWordRuns.get(text));
  const starts = Math.max(0, words.length - MODEL_RESEARCH_DICTATED_MIN_WORDS + 1);
  // What the user typed matters only for a run that is private, which is rare: read it then.
  return Array.from({ length: starts }, (_, start) =>
    wordRun(words.slice(start, start + MODEL_RESEARCH_DICTATED_MIN_WORDS)),
  ).some(
    (run) =>
      privates.some((text) => text.includes(run)) &&
      !proof.userTexts.some((text) => wordRun(wordsOf(text)).includes(run)),
  );
}

/**
 * The query that may be searched for a model's request, or null when nothing may: copied from a source, or nothing
 * left after the parts that must not leave were removed.
 */
export function vetModelResearchQuery(
  query: string,
  proof: ModelResearchQueryProof,
): string | null {
  if (isDictatedBySource(query, proof)) {
    return null;
  }
  const typed = proof.userTexts.map((text) => text.toLowerCase());
  const index = buildResearchAddressIndex({ typedTexts: [...proof.userTexts], readUrls: [] });
  const kept = stripHostileCodePoints(query.normalize('NFC'))
    .split(/\s+/u)
    .filter(
      (token) =>
        token.length > 0 && mayLeave(token, typed, (address) => isProvenAddress(address, index)),
    )
    .join(' ');
  const cut = cutAtWord(kept).trim();
  // Asked again: taking a part out must not leave a dictated query behind.
  return cut.length >= MODEL_RESEARCH_QUERY_MIN_CHARS &&
    !isDictatedBySource(cut, proof) &&
    !carriesPrivateRun(cut, proof)
    ? cut
    : null;
}

/** The length limit, never through a word: half of "attacker.community" would be a domain nobody checked. */
function cutAtWord(query: string): string {
  if (query.length <= MODEL_RESEARCH_QUERY_MAX_CHARS) {
    return query;
  }
  const space = query.lastIndexOf(' ', MODEL_RESEARCH_QUERY_MAX_CHARS);
  return query.slice(0, space > 0 ? space : MODEL_RESEARCH_QUERY_MAX_CHARS);
}

/** An answer without the request tags a model left in it. Text with a code block is left as written. */
export function stripResearchRequestMarkup(content: string): string {
  const lowered = content.toLowerCase();
  if (!lowered.includes(MODEL_RESEARCH_OPEN_TAG) || content.includes(MODEL_RESEARCH_CODE_FENCE)) {
    return content;
  }
  const kept: string[] = [];
  let cursor = 0;
  let open = lowered.indexOf(MODEL_RESEARCH_OPEN_TAG);
  while (open >= 0) {
    const close = lowered.indexOf(MODEL_RESEARCH_CLOSE_TAG, open);
    if (close < 0) {
      break;
    }
    kept.push(content.slice(cursor, open));
    cursor = close + MODEL_RESEARCH_CLOSE_TAG.length;
    open = lowered.indexOf(MODEL_RESEARCH_OPEN_TAG, cursor);
  }
  kept.push(content.slice(cursor));
  return kept.join('').trim();
}
