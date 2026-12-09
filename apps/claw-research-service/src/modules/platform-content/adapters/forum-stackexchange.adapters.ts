import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentComment,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import { clampText } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  collectBounded,
  decodeEntities,
  fetchJson,
  isDigits,
  isoFromUnix,
  makeComment,
  makeMatch,
  notFound,
  num,
  pick,
  richText,
  str,
} from './forum-shared.adapters';

const PLATFORM = 'Stack Exchange';
const API = 'https://api.stackexchange.com/2.3/questions';
const ANSWERS_SHOWN = 3;
const QUESTION_CHARS = 3_000;
const ANSWER_CHARS = 1_500;
const COMMENTS_ASKED = 20;
const NETWORK_SITES: Readonly<Record<string, string>> = {
  'stackoverflow.com': 'stackoverflow',
  'serverfault.com': 'serverfault',
  'superuser.com': 'superuser',
  'askubuntu.com': 'askubuntu',
  'mathoverflow.net': 'mathoverflow.net',
};
const SUBDOMAIN = /^[a-z\d][a-z\d-]{0,40}$/u;
const SO_LANGUAGES: ReadonlySet<string> = new Set(['es', 'ja', 'pt', 'ru']);

/** The API `site` parameter for a host, or null when it is not on the network. */
export function stackExchangeSite(host: string): string | null {
  const fixed = Object.entries(NETWORK_SITES).find(([name]) => name === host)?.[1];
  if (fixed !== undefined) {
    return fixed;
  }
  const parts = host.split('.');
  if (
    host.endsWith('.stackoverflow.com') &&
    parts.length === 3 &&
    SO_LANGUAGES.has(parts[0] ?? '')
  ) {
    return `${parts[0]}.stackoverflow`;
  }
  if (!host.endsWith('.stackexchange.com')) {
    return null;
  }
  const labels = parts.slice(0, -2);
  if (labels.length === 0 || labels.length > 2 || !labels.every((label) => SUBDOMAIN.test(label))) {
    return null;
  }
  const [first, second] = labels;
  if (labels.length === 2) {
    return first === 'meta' ? `${second}.meta` : null;
  }
  return first === 'meta' || first === 'api' || first === 'www' ? null : (first ?? null);
}

function matchStackExchange(url: URL): PlatformContentMatch | null {
  const host = bareHost(url);
  const site = stackExchangeSite(host);
  if (site === null) {
    return null;
  }
  const [kind, id] = pathSegments(url);
  const valid = (kind === 'questions' || kind === 'q') && isDigits(id, 10);
  return valid
    ? makeMatch(PLATFORM, PlatformContentKind.QA, `https://${host}/questions/${id}`, { site, id })
    : null;
}

function items(value: unknown): unknown[] {
  return asArray(asObject(value)?.items);
}

function person(item: unknown): string | undefined {
  const name = str(pick(item, 'owner', 'display_name'));
  return name === undefined ? undefined : decodeEntities(name);
}

function answerBlock(answer: unknown, index: number): string {
  const accepted = pick(answer, 'is_accepted') === true;
  const label = accepted ? 'Accepted answer' : `Answer ${index + 1}`;
  const score = num(pick(answer, 'score')) ?? 0;
  const by = person(answer);
  return `${label} (score ${score}${by === undefined ? '' : `, by ${by}`}):\n${richText(str(pick(answer, 'body')) ?? '', ANSWER_CHARS)}`;
}

async function readLinked(ctx: PlatformContentContext, url: string): Promise<unknown[] | null> {
  const result = await fetchJson(ctx, url);
  return isBlocked(result) ? null : items(result.data);
}

async function readQuestion(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const { site = '', id = '' } = match.params;
  const query = `site=${encodeURIComponent(site)}&filter=withbody`;
  const question = await fetchJson(ctx, `${API}/${id}?${query}`);
  if (isBlocked(question)) {
    return question;
  }
  const head = asObject(items(question.data)[0]);
  if (head === null) {
    return notFound(PLATFORM);
  }
  const [answers, rawComments] = await Promise.all([
    readLinked(
      ctx,
      `${API}/${id}/answers?${query}&order=desc&sort=votes&pagesize=${ANSWERS_SHOWN + 1}`,
    ),
    readLinked(
      ctx,
      `${API}/${id}/comments?${query}&order=asc&sort=creation&pagesize=${COMMENTS_ASKED}`,
    ),
  ]);
  const acceptedId = num(head.accepted_answer_id);
  const ranked = [...(answers ?? [])].sort(
    (a, b) =>
      Number(num(pick(b, 'answer_id')) === acceptedId) -
      Number(num(pick(a, 'answer_id')) === acceptedId),
  );
  const comments = collectBounded(rawComments ?? [], (item): PlatformContentComment | null =>
    makeComment(
      richText(str(pick(item, 'body')) ?? ''),
      person(item),
      isoFromUnix(pick(item, 'creation_date')),
    ),
  );
  const warnings = [
    ...(answers === null ? ['The answers could not be read.'] : []),
    ...(rawComments === null ? ['The comments could not be read.'] : []),
  ];
  const caption = [
    richText(str(head.body) ?? '', QUESTION_CHARS),
    ...ranked.slice(0, ANSWERS_SHOWN).map((answer, index) => answerBlock(answer, index)),
  ].join('\n\n');
  const shownAnswers = Math.min(ranked.length, ANSWERS_SHOWN);
  const totalAnswers = num(head.answer_count);
  return buildRecord(match, {
    title: decodeEntities(str(head.title) ?? ''),
    caption: clampText(caption, 8_000),
    author: person(head),
    publishedAt: isoFromUnix(head.creation_date),
    comments,
    warnings: [
      ...warnings,
      ...(totalAnswers !== undefined && totalAnswers > shownAnswers
        ? [`Showing ${shownAnswers} of ${totalAnswers} answers (accepted first, then by votes).`]
        : []),
    ],
  });
}

export const stackExchangeAdapter: PlatformContentAdapter = {
  id: 'forum-stackexchange',
  hosts: ['api.stackexchange.com'],
  capabilities: { transcript: false, comments: true },
  match: matchStackExchange,
  read: readQuestion,
};
