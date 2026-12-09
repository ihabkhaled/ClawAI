import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import { clampText, toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  collectBounded,
  commentsCapWarning,
  fetchJson,
  isDigits,
  makeComment,
  makeMatch,
  notFound,
  num,
  pick,
  SEGMENT,
  str,
} from './forum-shared.adapters';

const PLATFORM = 'GitLab';
const API = 'https://gitlab.com/api/v4/projects';
const BODY_CHARS = 5_000;
const NOTES_PER_PAGE = 20;
const RESERVED = new Set([
  'explore',
  'users',
  'groups',
  'help',
  'dashboard',
  'admin',
  'api',
  'oauth',
  'profile',
  'search',
  'snippets',
  'public',
  'projects',
]);

function matchGitlab(url: URL): PlatformContentMatch | null {
  if (bareHost(url) !== 'gitlab.com') {
    return null;
  }
  const segments = pathSegments(url);
  const dash = segments.indexOf('-');
  const projectSegments = dash === -1 ? segments : segments.slice(0, dash);
  const rest = dash === -1 ? [] : segments.slice(dash + 1);
  const first = projectSegments[0];
  if (
    first === undefined ||
    RESERVED.has(first.toLowerCase()) ||
    projectSegments.length < 2 ||
    projectSegments.length > 6 ||
    !projectSegments.every((part) => SEGMENT.test(part))
  ) {
    return null;
  }
  const path = projectSegments.join('/');
  const base = `https://gitlab.com/${path}`;
  const [section, id] = rest;
  if ((section === 'issues' || section === 'merge_requests') && isDigits(id, 9)) {
    const issue = section === 'issues';
    return makeMatch(PLATFORM, PlatformContentKind.THREAD, `${base}/-/${section}/${id}`, {
      path,
      type: issue ? 'issue' : 'merge_request',
      id,
    });
  }
  return makeMatch(PLATFORM, PlatformContentKind.REPO, base, { path, type: 'project' });
}

async function readItem(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
  project: string,
): Promise<PlatformContentReadResult> {
  const issue = match.params.type === 'issue';
  const segment = issue ? 'issues' : 'merge_requests';
  const base = `${project}/${segment}/${match.params.id}`;
  const item = await fetchJson(ctx, base);
  if (isBlocked(item)) {
    return item;
  }
  const data = asObject(item.data);
  if (data === null) {
    return notFound(PLATFORM);
  }
  const total = num(data.user_notes_count);
  const warnings: string[] = [];
  let comments: ReturnType<typeof collectBounded> = [];
  if (total !== 0) {
    const notes = await fetchJson(
      ctx,
      `${base}/notes?per_page=${NOTES_PER_PAGE}&sort=asc&order_by=created_at`,
    );
    if (isBlocked(notes)) {
      warnings.push('The comments could not be read.');
    } else {
      comments = collectBounded(asArray(notes.data), (note) =>
        pick(note, 'system') === true
          ? null
          : makeComment(
              str(pick(note, 'body')),
              str(pick(note, 'author', 'name')),
              toIsoDate(str(pick(note, 'created_at'))),
            ),
      );
    }
  }
  const labels = asArray(data.labels).filter((label): label is string => typeof label === 'string');
  const status = [str(data.state), ...labels].filter((part) => part !== undefined).join(', ');
  return buildRecord(match, {
    title: str(data.title),
    caption: clampText(`[${status}]\n${str(data.description) ?? ''}`, BODY_CHARS),
    author: str(pick(data, 'author', 'name')),
    publishedAt: toIsoDate(str(data.created_at)),
    comments,
    warnings: [...warnings, ...commentsCapWarning(comments.length, total)],
  });
}

export const gitlabAdapter: PlatformContentAdapter = {
  id: 'forum-gitlab',
  hosts: ['gitlab.com'],
  capabilities: { transcript: false, comments: true },
  match: matchGitlab,
  async read(match, ctx): Promise<PlatformContentReadResult> {
    const project = `${API}/${encodeURIComponent(match.params.path ?? '')}`;
    if (match.params.type !== 'project') {
      return readItem(match, ctx, project);
    }
    const result = await fetchJson(ctx, project);
    if (isBlocked(result)) {
      return result;
    }
    const data = asObject(result.data);
    if (data === null) {
      return notFound(PLATFORM);
    }
    const topics = asArray(data.topics).filter(
      (topic): topic is string => typeof topic === 'string',
    );
    return buildRecord(match, {
      title: str(data.name_with_namespace) ?? str(data.path_with_namespace),
      caption: clampText(
        [
          str(data.description) ?? '',
          `Stars: ${num(data.star_count) ?? 0}; forks: ${num(data.forks_count) ?? 0}; default branch: ${str(data.default_branch) ?? 'n/a'}.`,
          ...(topics.length > 0 ? [`Topics: ${topics.join(', ')}.`] : []),
        ].join('\n'),
        BODY_CHARS,
      ),
      publishedAt: toIsoDate(str(data.created_at)),
      thumbnailUrl: str(data.avatar_url),
      warnings: ['Only the project description is read; the README is not fetched.'],
    });
  },
};
