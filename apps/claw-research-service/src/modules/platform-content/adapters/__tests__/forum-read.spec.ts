import { describe, expect, it } from 'vitest';

import { PlatformContentBlockedReason } from '../../enums/platform-content-blocked-reason.enum';
import type {
  PlatformContentBlocked,
  PlatformContentReadResult,
  PlatformContentRecord,
} from '../../types/platform-content.types';
import { HN_MAX_ITEM_REQUESTS } from '../forum-hackernews.adapters';
import { readVia, refusal } from './forum-test-helpers';

function asRecord(result: PlatformContentReadResult): PlatformContentRecord {
  if ('blocked' in result) {
    throw new Error(`blocked: ${result.reason}`);
  }
  return result;
}

function asBlocked(result: PlatformContentReadResult): PlatformContentBlocked {
  if (!('blocked' in result)) {
    throw new Error('expected a block');
  }
  return result;
}

const manyComments = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    body: `comment ${i}`,
    user: { login: `u${i}` },
    created_at: '2020-01-01T00:00:00Z',
  }));

describe('GitHub', () => {
  const API = 'https://api.github.com/repos/microsoft/vscode';

  it('reads an issue with at most 20 comments and a cap warning', async () => {
    const seen: string[] = [];
    const record = asRecord(
      await readVia(
        'https://github.com/microsoft/vscode/issues/1',
        {
          [`${API}/issues/1/comments`]: manyComments(30),
          [`${API}/issues/1`]: {
            title: 'Open Source VS Code',
            body: 'Please open source it',
            state: 'closed',
            comments: 50,
            labels: [{ name: 'feature' }],
            user: { login: 'chrisdias' },
            created_at: '2015-10-13T00:00:00Z',
          },
        },
        seen,
      ),
    );
    expect(record.title).toBe('Open Source VS Code');
    expect(record.author).toBe('chrisdias');
    expect(record.caption).toContain('closed, feature');
    expect(record.comments).toHaveLength(20);
    expect(record.warnings.join(' ')).toContain('20 of 50');
    expect(seen.every((url) => url.startsWith('https://api.github.com/'))).toBe(true);
  });

  it('reads a pull request through the pulls endpoint', async () => {
    const record = asRecord(
      await readVia('https://github.com/microsoft/vscode/pull/7', {
        [`${API}/issues/7/comments`]: [],
        [`${API}/pulls/7`]: { title: 'Fix', body: 'b', state: 'closed', merged: true, comments: 0 },
      }),
    );
    expect(record.caption).toContain('merged');
  });

  it('reports the anonymous rate limit as rate-limited', async () => {
    const result = asBlocked(
      await readVia('https://github.com/microsoft/vscode/issues/1', {
        [API]: refusal(PlatformContentBlockedReason.FORBIDDEN),
      }),
    );
    expect(result.reason).toBe(PlatformContentBlockedReason.RATE_LIMITED);
  });

  it('refuses a discussion honestly without any request', async () => {
    const seen: string[] = [];
    const result = asBlocked(
      await readVia('https://github.com/microsoft/vscode/discussions/3', {}, seen),
    );
    expect(result.reason).toBe(PlatformContentBlockedReason.LOGIN_WALL);
    expect(seen).toHaveLength(0);
  });

  it('reads a repo with the README', async () => {
    const record = asRecord(
      await readVia('https://github.com/microsoft/vscode', {
        [`${API}/readme`]: '# VS Code\nEditor',
        [API]: {
          full_name: 'microsoft/vscode',
          description: 'Code editing',
          stargazers_count: 5,
          language: 'TypeScript',
          owner: { login: 'microsoft' },
        },
      }),
    );
    expect(record.title).toBe('microsoft/vscode');
    expect(record.caption).toContain('README:');
    expect(record.caption).toContain('Editor');
  });

  it('keeps the repo when the README is refused', async () => {
    const record = asRecord(
      await readVia('https://github.com/microsoft/vscode', {
        [`${API}/readme`]: refusal(PlatformContentBlockedReason.NOT_FOUND),
        [API]: { full_name: 'microsoft/vscode' },
      }),
    );
    expect(record.warnings).toContain('The README could not be read.');
  });

  it('reads a gist', async () => {
    const record = asRecord(
      await readVia('https://gist.github.com/octocat/aa5a315d61ae9438b18d', {
        'https://api.github.com/gists/aa5a315d61ae9438b18d/comments': [
          { body: 'nice', user: { login: 'x' } },
        ],
        'https://api.github.com/gists/aa5a315d61ae9438b18d': {
          description: 'hello',
          owner: { login: 'octocat' },
          comments: 1,
          files: { 'a.txt': { filename: 'a.txt', content: 'print(1)' } },
        },
      }),
    );
    expect(record.title).toBe('hello');
    expect(record.caption).toContain('print(1)');
    expect(record.comments).toHaveLength(1);
  });
});

describe('GitLab', () => {
  it('reads an issue with notes, skipping system notes', async () => {
    const base = 'https://gitlab.com/api/v4/projects/gitlab-org%2Fgitlab/issues/5';
    const record = asRecord(
      await readVia('https://gitlab.com/gitlab-org/gitlab/-/issues/5', {
        [`${base}/notes`]: [
          { body: 'changed label', system: true },
          { body: 'real note', author: { name: 'Ann' } },
        ],
        [base]: {
          title: 'Bug',
          description: 'text',
          state: 'opened',
          user_notes_count: 2,
          author: { name: 'Bob' },
        },
      }),
    );
    expect(record.title).toBe('Bug');
    expect(record.comments).toEqual([{ text: 'real note', author: 'Ann' }]);
  });

  it('reads a project', async () => {
    const record = asRecord(
      await readVia('https://gitlab.com/gitlab-org/gitlab', {
        'https://gitlab.com/api/v4/projects/gitlab-org%2Fgitlab': {
          name_with_namespace: 'GitLab.org / GitLab',
          description: 'DevSecOps',
          star_count: 1,
          topics: ['ruby'],
        },
      }),
    );
    expect(record.title).toBe('GitLab.org / GitLab');
    expect(record.caption).toContain('ruby');
  });

  it('reads a merge request from the merge_requests endpoint', async () => {
    const base = 'https://gitlab.com/api/v4/projects/a%2Fb/merge_requests/9';
    const record = asRecord(
      await readVia('https://gitlab.com/a/b/-/merge_requests/9', {
        [base]: { title: 'MR', description: 'd', state: 'merged', user_notes_count: 0 },
      }),
    );
    expect(record.title).toBe('MR');
  });
});

describe('Stack Exchange', () => {
  it('reads the question, accepted answer first, and comments', async () => {
    const seen: string[] = [];
    const base = 'https://api.stackexchange.com/2.3/questions/11227809';
    const record = asRecord(
      await readVia(
        'https://stackoverflow.com/questions/11227809/why-is-it-fast',
        {
          [`${base}/answers`]: {
            items: [
              { answer_id: 1, score: 100, body: '<p>top voted</p>', owner: { display_name: 'A' } },
              {
                answer_id: 2,
                score: 5,
                is_accepted: true,
                body: '<p>accepted &amp; right</p>',
                owner: { display_name: 'B' },
              },
            ],
          },
          [`${base}/comments`]: {
            items: Array.from({ length: 25 }, (_, i) => ({
              body: `<b>c${i}</b>`,
              owner: { display_name: 'C' },
            })),
          },
          [base]: {
            items: [
              {
                title: 'Why is it &#39;fast&#39;?',
                body: '<p>Question <code>x</code></p>',
                owner: { display_name: 'GMan' },
                creation_date: 1340805096,
                accepted_answer_id: 2,
                answer_count: 25,
              },
            ],
          },
        },
        seen,
      ),
    );
    expect(record.title).toBe("Why is it 'fast'?");
    expect(record.caption?.indexOf('accepted & right')).toBeLessThan(
      record.caption?.indexOf('top voted') ?? 0,
    );
    expect(record.comments).toHaveLength(20);
    expect(record.warnings.join(' ')).toContain('answers');
    expect(seen).toHaveLength(3);
    expect(seen[0]).toContain('site=stackoverflow');
  });

  it('maps a network site and a meta site to the API site parameter', async () => {
    const seen: string[] = [];
    await readVia('https://meta.math.stackexchange.com/questions/5/x', {}, seen);
    expect(seen[0]).toContain('site=math.meta');
  });

  it('is not-found when the API returns no item', async () => {
    const result = asBlocked(
      await readVia('https://superuser.com/questions/5/x', {
        'https://api.stackexchange.com/': { items: [] },
      }),
    );
    expect(result.reason).toBe(PlatformContentBlockedReason.NOT_FOUND);
  });
});

describe('Hacker News', () => {
  it('stays inside the request budget and caps comments at 20', async () => {
    let calls = 0;
    const kids = Array.from({ length: 200 }, (_, i) => i + 100);
    const record = asRecord(
      await readVia('https://news.ycombinator.com/item?id=8863', {
        'https://hacker-news.firebaseio.com/v0/item/8863.json': {
          id: 8863,
          type: 'story',
          title: 'My YC app',
          by: 'dhouston',
          time: 1175714200,
          url: 'http://x.example',
          descendants: 71,
          kids,
        },
        'https://hacker-news.firebaseio.com/v0/item/': (url: string) => {
          calls += 1;
          const id = Number(/item\/(\d+)\.json/u.exec(url)?.[1]);
          return {
            id,
            type: 'comment',
            by: 'u',
            text: `<p>comment ${id}</p>`,
            time: 1175714300,
            kids: [id + 1000],
          };
        },
      }),
    );
    expect(record.comments).toHaveLength(20);
    expect(calls + 1).toBeLessThanOrEqual(HN_MAX_ITEM_REQUESTS);
    expect(record.caption).toContain('Link: http://x.example');
    expect(record.warnings.join(' ')).toContain('of 71');
  });

  it('skips dead and deleted comments without spending a slot', async () => {
    const record = asRecord(
      await readVia('https://news.ycombinator.com/item?id=1', {
        'https://hacker-news.firebaseio.com/v0/item/1.json': {
          id: 1,
          type: 'story',
          title: 'T',
          kids: [2, 3],
        },
        'https://hacker-news.firebaseio.com/v0/item/2.json': {
          id: 2,
          type: 'comment',
          deleted: true,
        },
        'https://hacker-news.firebaseio.com/v0/item/3.json': {
          id: 3,
          type: 'comment',
          text: 'ok',
          by: 'a',
        },
      }),
    );
    expect(record.comments).toEqual([{ text: 'ok', author: 'a' }]);
  });

  it('is not-found for a null item', async () => {
    const result = asBlocked(
      await readVia('https://news.ycombinator.com/item?id=9', {
        'https://hacker-news.firebaseio.com/': 'null',
      }),
    );
    expect(result.reason).toBe(PlatformContentBlockedReason.NOT_FOUND);
  });
});

describe('Lobsters', () => {
  it('reads the story and comments, accepting an object or a string user', async () => {
    const record = asRecord(
      await readVia('https://lobste.rs/s/zr7ndo/slug', {
        'https://lobste.rs/s/zr7ndo.json': {
          title: 'Router',
          url: 'https://blog.example/x',
          description_plain: 'desc',
          created_at: '2026-12-05T07:59:52.498-06:00',
          submitter_user: { username: 'mtlynch' },
          comment_count: 2,
          comments: [
            { comment_plain: 'first', commenting_user: 'a' },
            { comment: '<p>second</p>', commenting_user: { username: 'b' }, is_deleted: false },
            { comment_plain: 'gone', is_deleted: true },
          ],
        },
      }),
    );
    expect(record.author).toBe('mtlynch');
    expect(record.comments.map((c) => c.text)).toEqual(['first', 'second']);
    expect(record.publishedAt).toBeDefined();
  });
});

describe('DEV.to and Hashnode', () => {
  it('reads an article with nested comments (cap 20)', async () => {
    const child = (i: number) => ({ body_html: `<p>child ${i}</p>`, user: { name: 'k' } });
    const record = asRecord(
      await readVia('https://dev.to/devteam/win-2j2k', {
        'https://dev.to/api/comments?a_id=5077193': Array.from({ length: 15 }, (_, i) => ({
          body_html: `<p>top ${i}</p>`,
          user: { name: 'u' },
          created_at: '2026-12-04T14:00:00Z',
          children: [child(i), child(i + 100)],
        })),
        'https://dev.to/api/articles/devteam/win-2j2k': {
          id: 5077193,
          title: 'Win',
          body_markdown: 'body',
          user: { name: 'DEV' },
          published_at: '2026-12-04T14:00:00Z',
          comments_count: 45,
          cover_image: 'https://media.dev.to/a.png',
        },
      }),
    );
    expect(record.comments).toHaveLength(20);
    expect(record.thumbnailUrl).toBe('https://media.dev.to/a.png');
    expect(record.warnings.join(' ')).toContain('of 45');
  });

  it('reads a Hashnode post through GraphQL', async () => {
    const seen: string[] = [];
    const record = asRecord(
      await readVia(
        'https://engineering.hashnode.dev/my-post',
        {
          'https://gql.hashnode.com/': (url: string) =>
            decodeURIComponent(url).includes('comments(first')
              ? {
                  data: {
                    publication: {
                      post: {
                        comments: {
                          edges: [
                            { node: { content: { markdown: 'nice' }, author: { name: 'z' } } },
                          ],
                        },
                      },
                    },
                  },
                }
              : {
                  data: {
                    publication: {
                      post: {
                        title: 'T',
                        content: { markdown: '# hi' },
                        author: { name: 'A' },
                        publishedAt: '2026-01-01T00:00:00Z',
                      },
                    },
                  },
                },
        },
        seen,
      ),
    );
    expect(record.title).toBe('T');
    expect(record.comments).toHaveLength(1);
    expect(seen).toHaveLength(2);
  });

  it('passes a Hashnode 429 through and blocks as rate-limited on an unusable answer', async () => {
    const limited = asBlocked(
      await readVia('https://engineering.hashnode.dev/my-post', {
        'https://gql.hashnode.com/': refusal(PlatformContentBlockedReason.RATE_LIMITED),
      }),
    );
    expect(limited.reason).toBe(PlatformContentBlockedReason.RATE_LIMITED);
    const odd = asBlocked(
      await readVia('https://engineering.hashnode.dev/my-post', {
        'https://gql.hashnode.com/': { errors: [{ message: 'x' }] },
      }),
    );
    expect(odd.reason).toBe(PlatformContentBlockedReason.RATE_LIMITED);
  });
});

describe('Wikipedia, Commons, Steam', () => {
  it('reads a Wikipedia article from its own language host', async () => {
    const seen: string[] = [];
    const record = asRecord(
      await readVia(
        'https://ar.wikipedia.org/wiki/Alan_Turing',
        {
          'https://ar.wikipedia.org/api/rest_v1/page/summary/': {
            title: 'Alan Turing',
            description: 'mathematician',
            extract: 'short',
            timestamp: '2026-01-01T00:00:00Z',
            thumbnail: { source: 'https://upload.wikimedia.org/a.jpg' },
          },
          'https://ar.wikipedia.org/w/api.php': {
            query: { pages: [{ extract: 'Full long extract of the article.' }] },
          },
        },
        seen,
      ),
    );
    expect(record.caption).toContain('Full long extract');
    expect(record.thumbnailUrl).toBe('https://upload.wikimedia.org/a.jpg');
    expect(seen.every((url) => new URL(url).hostname === 'ar.wikipedia.org')).toBe(true);
  });

  it('falls back to the summary with a warning', async () => {
    const record = asRecord(
      await readVia('https://en.wikipedia.org/wiki/Alan_Turing', {
        'https://en.wikipedia.org/api/rest_v1/page/summary/': {
          title: 'Alan Turing',
          extract: 'short',
        },
      }),
    );
    expect(record.caption).toBe('short');
    expect(record.warnings).toContain('Only the article summary could be read.');
  });

  it('reads Commons file metadata', async () => {
    const record = asRecord(
      await readVia('https://commons.wikimedia.org/wiki/File:Example.jpg', {
        'https://commons.wikimedia.org/w/api.php': {
          query: {
            pages: [
              {
                title: 'File:Example.jpg',
                imageinfo: [
                  {
                    width: 10,
                    height: 20,
                    mime: 'image/jpeg',
                    thumburl: 'https://upload.wikimedia.org/t.jpg',
                    extmetadata: {
                      ImageDescription: { value: '<b>A cat</b>' },
                      LicenseShortName: { value: 'CC BY-SA 4.0' },
                      Artist: { value: '<a href="x">Jane</a>' },
                    },
                  },
                ],
              },
            ],
          },
        },
      }),
    );
    expect(record.caption).toBe('A cat');
    expect(record.author).toBe('Jane');
    expect(record.imageNotes).toEqual(['10x20 image/jpeg', 'License: CC BY-SA 4.0']);
  });

  it('reads a Steam app with news as comment-equivalents and says so', async () => {
    const record = asRecord(
      await readVia('https://store.steampowered.com/app/620/Portal_2/', {
        'https://store.steampowered.com/api/appdetails': {
          '620': {
            success: true,
            data: {
              name: 'Portal 2',
              short_description: 'Puzzle',
              developers: ['Valve'],
              publishers: ['Valve'],
              genres: [{ description: 'Action' }],
              release_date: { date: 'Apr 18, 2011' },
              price_overview: { final_formatted: '$9.99' },
              header_image: 'https://cdn.steam.example/h.jpg',
            },
          },
        },
        'https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/': {
          appnews: {
            newsitems: [{ title: 'Patch', contents: 'fixes', author: 'Valve', date: 1300000000 }],
          },
        },
      }),
    );
    expect(record.title).toBe('Portal 2');
    expect(record.caption).toContain('Price: $9.99');
    expect(record.comments).toHaveLength(1);
    expect(record.warnings.join(' ')).toContain('not player reviews');
  });

  it('is not-found when Steam says success false', async () => {
    const result = asBlocked(
      await readVia('https://store.steampowered.com/app/1', {
        'https://store.steampowered.com/api/appdetails': { '1': { success: false } },
      }),
    );
    expect(result.reason).toBe(PlatformContentBlockedReason.NOT_FOUND);
  });
});

describe('known-blocked family', () => {
  const imdb = 'https://www.imdb.com/title/tt0111161/';

  it('reports an empty 202 body as captcha', async () => {
    const result = asBlocked(await readVia(imdb, { [imdb]: '' }));
    expect(result.reason).toBe(PlatformContentBlockedReason.CAPTCHA);
  });

  it('passes a 403 through as forbidden, with one fetch only', async () => {
    const seen: string[] = [];
    const result = asBlocked(
      await readVia(
        'https://rumble.com/c/Rumble',
        { 'https://rumble.com/': refusal(PlatformContentBlockedReason.FORBIDDEN) },
        seen,
      ),
    );
    expect(result.reason).toBe(PlatformContentBlockedReason.FORBIDDEN);
    expect(seen).toHaveLength(1);
  });

  it('detects a challenge page without og data as captcha and a bare shell as js-only', async () => {
    const challenge = asBlocked(
      await readVia('https://www.quora.com/What-is-x', {
        'https://www.quora.com/': '<html><title>Just a moment...</title></html>',
      }),
    );
    expect(challenge.reason).toBe(PlatformContentBlockedReason.CAPTCHA);
    const shell = asBlocked(
      await readVia('https://www.quora.com/What-is-x', {
        'https://www.quora.com/': '<html><div id="root"></div></html>',
      }),
    );
    expect(shell.reason).toBe(PlatformContentBlockedReason.JS_ONLY);
  });

  it('returns og metadata when the page serves it (Goodreads)', async () => {
    const record = asRecord(
      await readVia('https://www.goodreads.com/book/show/5107.The_Catcher_in_the_Rye', {
        'https://www.goodreads.com/':
          '<head><meta property="og:title" content="The Catcher in the Rye by J.D. Salinger"><meta content="A novel &amp; more" property="og:description"><meta property="og:image" content="https://i.gr-assets.com/x.jpg"></head>',
      }),
    );
    expect(record.title).toBe('The Catcher in the Rye by J.D. Salinger');
    expect(record.caption).toBe('A novel & more');
    expect(record.thumbnailUrl).toBe('https://i.gr-assets.com/x.jpg');
    expect(record.warnings[0]).toContain('preview');
  });
});

describe('host discipline', () => {
  it('the fake context throws on any host outside the adapter hosts, so every read above stayed inside', async () => {
    const { fakeContext } = await import('./forum-test-helpers');
    const { githubAdapter } = await import('../forum-github.adapters');
    const ctx = fakeContext(githubAdapter, {});
    await expect(
      ctx.fetchPublic('https://evil.example/x', { accept: 'application/json' }),
    ).rejects.toThrow('host not allowed');
  });
});
