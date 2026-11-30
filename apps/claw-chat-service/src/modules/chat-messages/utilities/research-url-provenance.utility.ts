/**
 * Which addresses may be fetched (owner report 2026-11-30). A model invents plausible links, so CODE decides: an
 * address is fetched only when the user typed it, a search or a read page returned it, or it is the platform's own
 * site. Pure and linear; whether an allowed address may be OPENED (robots, SSRF) stays research-service's decision.
 */
import { detectUrlsInText } from '@claw/shared-utilities';

import { BusinessException } from '../../../common/errors';

import {
  RESEARCH_ADDRESS_TRAILING_CHARS,
  RESEARCH_HOST_BOUNDARY_AFTER,
  RESEARCH_HOST_BOUNDARY_BEFORE,
  RESEARCH_HOST_LABEL_START,
  RESEARCH_HOST_LIBRARY_SUFFIX,
  RESEARCH_PROVENANCE_MAX_URLS_PER_TEXT,
  RESEARCH_WWW_PREFIX,
  WEB_FETCH_UNPROVEN_ADDRESS_MESSAGE,
  WEB_SOURCE_OPEN_TAG_START,
} from '../constants/research-url-provenance.constants';
import type {
  ResearchAddressIndex,
  ResearchAddressMessage,
  ResearchKnownAddresses,
  ResearchUrlProvenance,
  ToolLoopProvenanceInput,
} from '../types/research-url-provenance.types';

function trimTrailing(value: string, drop: (char: string) => boolean): string {
  let end = value.length;
  while (end > 0 && drop(value.charAt(end - 1))) {
    end -= 1;
  }
  return value.slice(0, end);
}

function parseWebUrl(value: string): URL | null {
  try {
    const url = new URL(value);
    const isWeb = url.protocol === 'http:' || url.protocol === 'https:';
    return isWeb && url.username === '' && url.password === '' ? url : null;
  } catch {
    return null;
  }
}

function bareHost(host: string): string {
  const lowered = host.toLowerCase();
  return lowered.startsWith(RESEARCH_WWW_PREFIX)
    ? lowered.slice(RESEARCH_WWW_PREFIX.length)
    : lowered;
}

/**
 * One address in comparable form: scheme, `www.`, a trailing slash and the fragment do not change which page it is.
 * Path and query do, so an address with something added to it is a different one. Null when not a web address.
 */
export function researchAddressKey(value: string): string | null {
  const url = parseWebUrl(
    trimTrailing(value.trim(), (char) => RESEARCH_ADDRESS_TRAILING_CHARS.has(char)),
  );
  return url === null
    ? null
    : `${bareHost(url.host)}${trimTrailing(url.pathname, (char) => char === '/')}${url.search}`;
}

/** Every web address written in a text. */
export function addressesInText(text: string): string[] {
  return detectUrlsInText(text, { max: RESEARCH_PROVENANCE_MAX_URLS_PER_TEXT });
}

export function buildResearchAddressIndex(provenance: ResearchUrlProvenance): ResearchAddressIndex {
  const keys = [...provenance.typedTexts.flatMap(addressesInText), ...provenance.readUrls]
    .map(researchAddressKey)
    .filter((key): key is string => key !== null);
  const site = parseWebUrl(provenance.siteUrl?.trim() ?? '');
  return {
    keys: new Set(keys),
    loweredTypedTexts: provenance.typedTexts.map((text) => text.toLowerCase()),
    siteHost: site === null ? null : bareHost(site.host),
  };
}

/** True when `host` stands at `at` as a whole name: not inside a longer one, not the domain of an email address. */
function isWholeHostAt(text: string, host: string, at: number): boolean {
  const start = text.slice(0, at).endsWith(RESEARCH_WWW_PREFIX)
    ? at - RESEARCH_WWW_PREFIX.length
    : at;
  const end = at + host.length;
  const after = text.charAt(end);
  const continues = after === '.' && RESEARCH_HOST_LABEL_START.test(text.charAt(end + 1));
  return (
    !RESEARCH_HOST_BOUNDARY_BEFORE.test(text.charAt(start - 1)) &&
    !RESEARCH_HOST_BOUNDARY_AFTER.test(after) &&
    !continues
  );
}

/** A domain the user typed that the link detector does not recognise ("acme.museum"). */
function userNamedHost(texts: readonly string[], host: string): boolean {
  if (!host.includes('.') || host.endsWith(RESEARCH_HOST_LIBRARY_SUFFIX)) {
    return false;
  }
  return texts.some((text) => {
    for (let at = text.indexOf(host); at >= 0; at = text.indexOf(host, at + 1)) {
      if (isWholeHostAt(text, host, at)) {
        return true;
      }
    }
    return false;
  });
}

/** May this address be fetched? Only on evidence from outside the model. */
export function isProvenAddress(value: string, index: ResearchAddressIndex): boolean {
  const key = researchAddressKey(value);
  const url = parseWebUrl(value.trim());
  if (key === null || url === null) {
    return false;
  }
  const host = bareHost(url.host);
  if (index.keys.has(key) || host === index.siteHost) {
    return true;
  }
  // The front page of a domain the user typed. Never a path under it: that part would be the model's.
  const isFrontPage = url.pathname === '/' && url.search === '';
  return isFrontPage && userNamedHost(index.loweredTypedTexts, host);
}

/**
 * A `web_fetch` for an address the model was never given is refused before anything is spent. The refusal tells it
 * to search instead, which is how a link becomes one it was given. A call with no address keeps its own error.
 */
export function assertProvenFetchAddress(
  call: { function: { arguments: Record<string, unknown> } },
  index: ResearchAddressIndex,
): void {
  const url = call.function.arguments['url'];
  if (typeof url === 'string' && url.length > 0 && !isProvenAddress(url, index)) {
    throw new BusinessException(WEB_FETCH_UNPROVEN_ADDRESS_MESSAGE, 'OLLAMA_TOOL_CALL_FAILED');
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(asRecord) : [];
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** The pages stored on a message: its research evidence (and the links their text carries) and its citations. */
function storedAddresses(metadata: unknown): string[] {
  const stored = asRecord(metadata);
  const items = listOf(asRecord(asRecord(stored['research'])['bundle'])['items']);
  const citations = listOf(stored['citations']);
  return [
    ...[...items, ...citations].map((entry) => textOf(entry['url'])),
    ...items.flatMap((item) => addressesInText(textOf(item['snippet']))),
  ].filter((url) => url.length > 0);
}

/**
 * What a model in the tool loop has been GIVEN, so it may follow a link it saw: the user's turns, the system prompt
 * (evidence, memory, files, the platform), fenced web tool results, pages crawled for this turn, and stored research.
 * Its own turns are not in it, and neither is a failed call's error (it carries no `web_source` fence).
 */
export function toolLoopProvenance(input: ToolLoopProvenanceInput): ResearchUrlProvenance {
  const stored = conversationProvenance(input.storedMessages);
  const given = input.wireMessages.filter(
    (message) =>
      message.role === 'system' ||
      (message.role === 'tool' && message.content.includes(WEB_SOURCE_OPEN_TAG_START)),
  );
  const pages = input.crawlPages ?? [];
  return {
    typedTexts: input.wireMessages
      .filter((message) => message.role === 'user')
      .map((message) => message.content),
    readUrls: [
      ...stored.readUrls,
      ...given.flatMap((message) => addressesInText(message.content)),
      ...pages.flatMap((page) => [page.url, ...addressesInText(page.content)]),
    ],
    ...(input.siteUrl === undefined ? {} : { siteUrl: input.siteUrl }),
  };
}

/**
 * What a conversation proves. The user's words count as typed; stored research and citations count as read. An
 * assistant's own text proves nothing: a link a model made up in an earlier answer stays made up.
 */
export function conversationProvenance(
  messages: readonly ResearchAddressMessage[],
): ResearchKnownAddresses {
  return {
    typedTexts: messages
      .filter((message) => message.role === 'USER')
      .map((message) => message.content),
    readUrls: messages.flatMap((message) => storedAddresses(message.metadata)),
  };
}
