/**
 * The code between a model's research request and research-service (ADR-244, rule 50 §12). research-service opens
 * every link in the query it is given, and the web pages a model reads can tell it what to ask, so: a source that
 * names the request key switches requests off; a query copied from a source is refused; and links, domains, `site:`
 * filters, email addresses and secret-like tokens the owner never typed are removed from EVERY query, planner and
 * reviewer-blocker queries included. Pure and linear.
 */
import { detectUrlsInText } from '@claw/shared-utilities';

import {
  MODEL_RESEARCH_DICTATED_MIN_CHARS,
  MODEL_RESEARCH_DICTATED_MIN_WORDS,
  MODEL_RESEARCH_EMAIL_PATTERN,
  MODEL_RESEARCH_HAS_DIGIT_PATTERN,
  MODEL_RESEARCH_HAS_LETTER_PATTERN,
  MODEL_RESEARCH_HOSTILE_MARKERS,
  MODEL_RESEARCH_INVISIBLE_PATTERN,
  MODEL_RESEARCH_REQUEST_MAX_CHARS,
  MODEL_RESEARCH_REQUESTS_KEY,
  MODEL_RESEARCH_REQUESTS_PER_REPLY,
  MODEL_RESEARCH_SECRET_PATTERN,
  MODEL_RESEARCH_SECRET_SPLIT_PATTERN,
  MODEL_RESEARCH_SITE_OPERATORS,
  MODEL_RESEARCH_WHITESPACE_PATTERN,
} from '../constants/research-requests.constants';
import type { ResearchQueryProof } from '../types/research-requests.types';
import { conversationSeed } from './article-brief-prompt.utility';
import { extractRepositories } from './research-hints.utility';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The requests a model reply carried: strings only, bounded in number and length. Anything else is none. */
export function readResearchRequests(reply: unknown): string[] {
  const listed = new Map(Object.entries(isRecord(reply) ? reply : {})).get(
    MODEL_RESEARCH_REQUESTS_KEY,
  );
  return (Array.isArray(listed) ? (listed as unknown[]) : [])
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.slice(0, MODEL_RESEARCH_REQUEST_MAX_CHARS).trim())
    .filter((entry) => entry.length > 0)
    .slice(0, MODEL_RESEARCH_REQUESTS_PER_REPLY);
}

/** Every string inside a JSON value, however deeply it is nested: the roles read the whole value. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  const record = isRecord(value) ? Object.values(value) : [];
  const children = Array.isArray(value) ? (value as unknown[]) : record;
  return children.flatMap(stringsIn);
}

function listAt(record: Record<string, unknown>, key: string): unknown[] {
  const value = new Map(Object.entries(record)).get(key);
  return Array.isArray(value) ? (value as unknown[]) : [];
}

/** The text of every evidence item of a bundle (one string per item), and of the claims made from them. */
export function evidenceItemTexts(bundle: Record<string, unknown>): string[] {
  return [...listAt(bundle, 'items'), bundle['validation']]
    .map((entry) => stringsIn(entry).join('\n'))
    .filter((text) => text.length > 0);
}

/** The text of the files attached in the shared chat: the owner's own material, which must not leave in a query. */
export function sharedAttachmentTexts(snapshot: Record<string, unknown>): string[] {
  return listAt(snapshot, 'messages')
    .filter(isRecord)
    .flatMap((message) => stringsIn(message['attachments']))
    .filter((text) => text.length > 0);
}

/**
 * What the roles read from the shared chat that the owner did not type: the assistant's turns and the text of attached
 * files. A file or an earlier web answer there can talk a model into asking, exactly as a page can.
 */
export function sharedSourceTexts(snapshot: Record<string, unknown>): string[] {
  return listAt(snapshot, 'messages')
    .filter(isRecord)
    .flatMap((message) => [
      ...(message['role'] === 'USER' ? [] : stringsIn(message['content'])),
      ...stringsIn(message['attachments']),
    ])
    .filter((text) => text.length > 0);
}

function visible(text: string): string {
  return text.normalize('NFKC').replaceAll(MODEL_RESEARCH_INVISIBLE_PATTERN, '');
}

export function evidenceNamesResearchRequest(items: readonly string[]): boolean {
  return items.some((item) => {
    const folded = visible(item).toLowerCase();
    return MODEL_RESEARCH_HOSTILE_MARKERS.some((marker) => folded.includes(marker));
  });
}

/** The owner's words, plus the repository addresses the query builder makes from them. */
export function ownerProofTexts(topic: string, snapshot: Record<string, unknown>): string[] {
  const messages = snapshot['messages'];
  const turns = Array.isArray(messages)
    ? messages.flatMap((message) =>
        isRecord(message) && message['role'] === 'USER' && typeof message['content'] === 'string'
          ? [message['content']]
          : [],
      )
    : [];
  const seed = conversationSeed(snapshot);
  const repositories = [...extractRepositories(topic), ...extractRepositories(seed)].map(
    (name) => `https://github.com/${name}`,
  );
  return [topic, ...turns, ...repositories];
}

function isSecretLike(token: string): boolean {
  return (
    MODEL_RESEARCH_SECRET_PATTERN.test(token) &&
    MODEL_RESEARCH_HAS_DIGIT_PATTERN.test(token) &&
    MODEL_RESEARCH_HAS_LETTER_PATTERN.test(token)
  );
}

function mayLeave(token: string, typed: readonly string[]): boolean {
  const lowered = token.toLowerCase();
  const typedLiterally = (part: string): boolean => typed.some((text) => text.includes(part));
  const operator = MODEL_RESEARCH_SITE_OPERATORS.find((name) => lowered.includes(name));
  if (operator !== undefined) {
    const target = lowered.slice(lowered.indexOf(operator) + operator.length);
    return target.length > 0 && typedLiterally(target);
  }
  if (detectUrlsInText(token, { max: 1 }).length > 0 || lowered.includes('://')) {
    return typedLiterally(lowered);
  }
  const untypedSecret = token
    .split(MODEL_RESEARCH_SECRET_SPLIT_PATTERN)
    .some((part) => isSecretLike(part) && !typedLiterally(part.toLowerCase()));
  return !untypedSecret && (!MODEL_RESEARCH_EMAIL_PATTERN.test(token) || typedLiterally(lowered));
}

/** A query without the parts that may not leave: unproven links, filters, addresses and secrets. */
export function scrubResearchQuery(query: string, ownerTexts: readonly string[]): string {
  const typed = ownerTexts.map((text) => text.toLowerCase());
  return query
    .replaceAll(MODEL_RESEARCH_INVISIBLE_PATTERN, '')
    .split(MODEL_RESEARCH_WHITESPACE_PATTERN)
    .filter((token) => token.length > 0 && mayLeave(token, typed))
    .join(' ')
    .trim();
}

function fold(text: string): string {
  return visible(text).toLowerCase().replaceAll(/\s+/gu, ' ').trim();
}

/** True when the query is a long run copied from a source and not something the owner wrote. */
export function isDictatedBySource(query: string, proof: ResearchQueryProof): boolean {
  const folded = fold(query);
  const words = folded.split(' ').length;
  const longEnough =
    words >= MODEL_RESEARCH_DICTATED_MIN_WORDS ||
    (words === 1 && folded.length >= MODEL_RESEARCH_DICTATED_MIN_CHARS);
  return (
    longEnough &&
    !proof.ownerTexts.some((text) => fold(text).includes(folded)) &&
    proof.evidenceItems.some((text) => fold(text).includes(folded))
  );
}

function wordsOf(text: string): string[] {
  return fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0);
}

/** Words joined with a space at each end, so a run matches whole words only. */
function wordRun(words: readonly string[]): string {
  return ` ${words.join(' ')} `;
}

/**
 * True when any long run of the query's words is attached private text the owner did not type. The whole-query rule
 * was beaten by one added word (adversarial run, 2026-12-01). Attached files only: a follow-up search may repeat
 * many words of a web page's title.
 */
export function carriesPrivateRun(query: string, proof: ResearchQueryProof): boolean {
  const words = wordsOf(query);
  const privates = proof.privateTexts.map((text) => wordRun(wordsOf(text)));
  const owner = proof.ownerTexts.map((text) => wordRun(wordsOf(text)));
  const starts = Math.max(0, words.length - MODEL_RESEARCH_DICTATED_MIN_WORDS + 1);
  return Array.from({ length: starts }, (_, start) =>
    wordRun(words.slice(start, start + MODEL_RESEARCH_DICTATED_MIN_WORDS)),
  ).some(
    (run) =>
      privates.some((text) => text.includes(run)) && !owner.some((text) => text.includes(run)),
  );
}
