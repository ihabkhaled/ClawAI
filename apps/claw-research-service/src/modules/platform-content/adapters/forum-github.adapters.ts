import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentBlocked,
  PlatformContentComment,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import { clampText, toIsoDate } from '../utilities/text.utility';
import {
  asArray,
  asObject,
  asRateLimited,
  buildRecord,
  collectBounded,
  commentsCapWarning,
  fetchJson,
  fetchText,
  isDigits,
  type JsonResult,
  makeComment,
  makeMatch,
  notFound,
  num,
  pick,
  SEGMENT,
  str,
} from './forum-shared.adapters';

const PLATFORM = 'GitHub';
const API = 'https://api.github.com';
const ACCEPT_API = 'application/vnd.github+json';
const ACCEPT_RAW = 'application/vnd.github.raw+json';
const COMMENTS_PER_PAGE = 20;
const README_CHARS = 4_000;
const BODY_CHARS = 5_000;
const OWNER = /^[A-Za-z\d](?:[A-Za-z\d-]{0,38})$/u;
const GIST_ID = /^[\da-f]{20,40}$/iu;
const RESERVED_OWNERS: ReadonlySet<string> = new Set([
  'about',
  'apps',
  'customer-stories',
  'enterprise',
  'events',
  'explore',
  'features',
  'issues',
  'login',
  'marketplace',
  'new',
  'notifications',
  'orgs',
  'pricing',
  'pulls',
  'search',
  'security',
  'settings',
  'sponsors',
  'topics',
  'trending',
  'users',
  'collections',
  'codespaces',
  'readme',
  'team',
  'organizations',
]);

type GithubKind = 'issue' | 'pull' | 'discussion' | 'repo';

function matchGithub(url: URL): PlatformContentMatch | null {
  if (bareHost(url) !== 'github.com') {
    return null;
  }
  const [owner, repo, section, id, ...rest] = pathSegments(url);
  if (
    owner === undefined ||
    repo === undefined ||
    !OWNER.test(owner) ||
    RESERVED_OWNERS.has(owner.toLowerCase())
  ) {
    return null;
  }
  if (!SEGMENT.test(repo)) {
    return null;
  }
  const base = `https://github.com/${owner}/${repo}`;
  const params = { owner, repo };
  if (section === undefined) {
    return makeMatch(PLATFORM, PlatformContentKind.REPO, base, {
      ...params,
      type: 'repo' satisfies GithubKind,
    });
  }
  if (!isDigits(id, 9)) {
    return null;
  }
  if (section === 'issues' && rest.length === 0) {
    return makeMatch(PLATFORM, PlatformContentKind.THREAD, `${base}/issues/${id}`, {
      ...params,
      type: 'issue',
      id,
    });
  }
  if (section === 'pull') {
    return makeMatch(PLATFORM, PlatformContentKind.THREAD, `${base}/pull/${id}`, {
      ...params,
      type: 'pull',
      id,
    });
  }
  if (section === 'discussions' && rest.length === 0) {
    return makeMatch(PLATFORM, PlatformContentKind.THREAD, `${base}/discussions/${id}`, {
      ...params,
      type: 'discussion',
      id,
    });
  }
  return null;
}

function repoApi(match: PlatformContentMatch): string {
  return `${API}/repos/${match.params.owner}/${match.params.repo}`;
}

async function githubJson(
  ctx: PlatformContentContext,
  url: string,
  accept = ACCEPT_API,
): Promise<JsonResult | PlatformContentBlocked> {
  const result = await fetchJson(ctx, url, accept);
  return isBlocked(result) ? asRateLimited(result, PLATFORM) : result;
}

async function readThread(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const isPull = match.params.type === 'pull';
  const issueUrl = `${repoApi(match)}/${isPull ? 'pulls' : 'issues'}/${match.params.id}`;
  const issue = await githubJson(ctx, issueUrl);
  if (isBlocked(issue)) {
    return issue;
  }
  const data = asObject(issue.data);
  if (data === null) {
    return notFound(PLATFORM);
  }
  const warnings: string[] = [];
  const total = num(data.comments);
  const comments = await readIssueComments(match, ctx, total, warnings);
  const labels = asArray(data.labels)
    .map((label) => str(pick(label, 'name')))
    .filter((l) => l !== undefined);
  const status = [str(data.state), data.merged === true ? 'merged' : undefined, ...labels]
    .filter((part) => part !== undefined)
    .join(', ');
  return buildRecord(match, {
    title: str(data.title),
    caption: clampText(`[${status}]\n${str(data.body) ?? ''}`, BODY_CHARS),
    author: str(pick(data, 'user', 'login')),
    publishedAt: toIsoDate(str(data.created_at)),
    comments,
    warnings: [...warnings, ...commentsCapWarning(comments.length, total)],
  });
}

async function readIssueComments(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
  total: number | undefined,
  warnings: string[],
): Promise<PlatformContentComment[]> {
  if (total === 0) {
    return [];
  }
  const url = `${repoApi(match)}/issues/${match.params.id}/comments?per_page=${COMMENTS_PER_PAGE}`;
  const result = await githubJson(ctx, url);
  if (isBlocked(result)) {
    warnings.push('The comments could not be read.');
    return [];
  }
  return collectBounded(asArray(result.data), (item) =>
    makeComment(
      str(pick(item, 'body')),
      str(pick(item, 'user', 'login')),
      toIsoDate(str(pick(item, 'created_at'))),
    ),
  );
}

async function readRepo(
  match: PlatformContentMatch,
  ctx: PlatformContentContext,
): Promise<PlatformContentReadResult> {
  const repo = await githubJson(ctx, repoApi(match));
  if (isBlocked(repo)) {
    return repo;
  }
  const data = asObject(repo.data);
  if (data === null) {
    return notFound(PLATFORM);
  }
  const warnings: string[] = [];
  const readme = await fetchText(ctx, `${repoApi(match)}/readme`, ACCEPT_RAW);
  let readmeText: string | undefined;
  if (isBlocked(readme)) {
    warnings.push('The README could not be read.');
  } else {
    readmeText = readme.text;
  }
  const facts = [
    str(data.description),
    `Language: ${str(data.language) ?? 'n/a'}; stars: ${num(data.stargazers_count) ?? 0}; forks: ${num(data.forks_count) ?? 0}; open issues: ${num(data.open_issues_count) ?? 0}.`,
    ...(asArray(data.topics).length > 0 ? [`Topics: ${asArray(data.topics).join(', ')}.`] : []),
  ];
  return buildRecord(match, {
    title: str(data.full_name),
    caption: clampText(
      [
        ...facts,
        ...(readmeText === undefined ? [] : ['README:', clampText(readmeText, README_CHARS)]),
      ].join('\n'),
      BODY_CHARS * 2,
    ),
    author: str(pick(data, 'owner', 'login')),
    publishedAt: toIsoDate(str(data.pushed_at)),
    thumbnailUrl: str(pick(data, 'owner', 'avatar_url')),
    warnings,
  });
}

export const githubAdapter: PlatformContentAdapter = {
  id: 'forum-github',
  hosts: ['api.github.com'],
  capabilities: { transcript: false, comments: true },
  match: matchGithub,
  async read(match, ctx) {
    switch (match.params.type) {
      case 'repo':
        return readRepo(match, ctx);
      case 'discussion':
        return blocked(
          PlatformContentBlockedReason.LOGIN_WALL,
          'GitHub only serves discussions through its GraphQL API, which needs a sign-in.',
        );
      default:
        return readThread(match, ctx);
    }
  },
};

function matchGist(url: URL): PlatformContentMatch | null {
  if (bareHost(url) !== 'gist.github.com') {
    return null;
  }
  const segments = pathSegments(url);
  const id = segments.at(-1);
  const valid =
    segments.length >= 1 && segments.length <= 2 && id !== undefined && GIST_ID.test(id);
  return valid
    ? makeMatch(PLATFORM, PlatformContentKind.REPO, `https://gist.github.com/${id}`, { id })
    : null;
}

export const githubGistAdapter: PlatformContentAdapter = {
  id: 'forum-github-gist',
  hosts: ['api.github.com'],
  capabilities: { transcript: false, comments: true },
  match: matchGist,
  async read(match, ctx) {
    const gist = await githubJson(ctx, `${API}/gists/${match.params.id}`);
    if (isBlocked(gist)) {
      return gist;
    }
    const data = asObject(gist.data);
    if (data === null) {
      return notFound(PLATFORM);
    }
    const files = Object.values(asObject(data.files) ?? {}).map(asObject);
    const first = files.find((file) => file !== null && typeof file.content === 'string') ?? null;
    const names = files.map((file) => str(file?.filename)).filter((name) => name !== undefined);
    const warnings = first?.truncated === true ? ['The first file was truncated by GitHub.'] : [];
    const commentsResult =
      num(data.comments) === 0
        ? null
        : await githubJson(ctx, `${API}/gists/${match.params.id}/comments`);
    const comments =
      commentsResult === null || isBlocked(commentsResult)
        ? []
        : collectBounded(asArray(commentsResult.data), (item) =>
            makeComment(
              str(pick(item, 'body')),
              str(pick(item, 'user', 'login')),
              toIsoDate(str(pick(item, 'created_at'))),
            ),
          );
    return buildRecord(match, {
      title: str(data.description) ?? names[0],
      caption: clampText(
        [
          `Files: ${names.join(', ')}`,
          typeof first?.content === 'string' ? first.content : '',
        ].join('\n'),
        BODY_CHARS,
      ),
      author: str(pick(data, 'owner', 'login')),
      publishedAt: toIsoDate(str(data.created_at)),
      comments,
      warnings: [
        ...warnings,
        ...(files.length > 1 ? [`Only the first of ${files.length} files is shown.`] : []),
      ],
    });
  },
};
