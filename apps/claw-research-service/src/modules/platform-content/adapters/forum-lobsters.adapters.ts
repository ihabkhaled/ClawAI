import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type { PlatformContentAdapter, PlatformContentMatch } from '../types/platform-content.types';
import { isBlocked } from '../utilities/blocked.utility';
import { toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import {
  asArray,
  asObject,
  buildRecord,
  collectBounded,
  commentsCapWarning,
  fetchJson,
  makeComment,
  makeMatch,
  notFound,
  num,
  pick,
  richText,
  str,
} from './forum-shared.adapters';

const PLATFORM = 'Lobsters';
const SHORT_ID = /^[a-z\d]{4,10}$/u;

function matchLobsters(url: URL): PlatformContentMatch | null {
  const [section, id] = pathSegments(url);
  const valid =
    bareHost(url) === 'lobste.rs' && section === 's' && id !== undefined && SHORT_ID.test(id);
  return valid
    ? makeMatch(PLATFORM, PlatformContentKind.THREAD, `https://lobste.rs/s/${id}`, { id })
    : null;
}

/** `submitter_user` is a name in the list endpoints and an object in the story endpoint. */
function userName(value: unknown): string | undefined {
  return str(value) ?? str(pick(value, 'username'));
}

export const lobstersAdapter: PlatformContentAdapter = {
  id: 'forum-lobsters',
  hosts: ['lobste.rs'],
  capabilities: { transcript: false, comments: true },
  match: matchLobsters,
  async read(match, ctx) {
    const result = await fetchJson(ctx, `https://lobste.rs/s/${match.params.id}.json`);
    if (isBlocked(result)) {
      return result;
    }
    const story = asObject(result.data);
    if (story === null) {
      return notFound(PLATFORM);
    }
    const comments = collectBounded(asArray(story.comments), (item) =>
      pick(item, 'is_deleted') === true
        ? null
        : makeComment(
            str(pick(item, 'comment_plain')) ?? richText(str(pick(item, 'comment')) ?? ''),
            userName(pick(item, 'commenting_user')),
            toIsoDate(str(pick(item, 'created_at'))),
          ),
    );
    const link = str(story.url);
    const description = str(story.description_plain) ?? richText(str(story.description) ?? '');
    const caption = [link === undefined ? '' : `Link: ${link}`, description]
      .filter((part) => part.length > 0)
      .join('\n');
    return buildRecord(match, {
      title: str(story.title),
      caption: caption.length > 0 ? caption : undefined,
      author: userName(story.submitter_user),
      publishedAt: toIsoDate(str(story.created_at)),
      comments,
      warnings: commentsCapWarning(comments.length, num(story.comment_count)),
    });
  },
};
