import { describe, expect, it } from 'vitest';

import { adapterFor } from './forum-test-helpers';

describe('forum adapters: match()', () => {
  it.each([
    ['https://github.com/microsoft/vscode/issues/1', 'forum-github'],
    ['https://github.com/microsoft/vscode/pull/22', 'forum-github'],
    ['https://github.com/microsoft/vscode/discussions/3', 'forum-github'],
    ['https://github.com/microsoft/vscode', 'forum-github'],
    ['https://gist.github.com/octocat/aa5a315d61ae9438b18d', 'forum-github-gist'],
    ['https://gitlab.com/gitlab-org/gitlab/-/issues/5', 'forum-gitlab'],
    ['https://gitlab.com/gitlab-org/gitlab/-/merge_requests/9', 'forum-gitlab'],
    ['https://gitlab.com/gitlab-org/gitlab', 'forum-gitlab'],
    ['https://stackoverflow.com/questions/11227809/why-is-it-fast', 'forum-stackexchange'],
    ['https://serverfault.com/questions/1/x', 'forum-stackexchange'],
    ['https://superuser.com/q/12', 'forum-stackexchange'],
    ['https://askubuntu.com/questions/12/x', 'forum-stackexchange'],
    ['https://math.stackexchange.com/questions/5/x', 'forum-stackexchange'],
    ['https://meta.math.stackexchange.com/questions/5/x', 'forum-stackexchange'],
    ['https://news.ycombinator.com/item?id=8863', 'forum-hackernews'],
    ['https://lobste.rs/s/zr7ndo/my_router', 'forum-lobsters'],
    ['https://dev.to/devteam/what-was-your-win-2j2k', 'forum-devto'],
    ['https://engineering.hashnode.dev/my-post', 'forum-hashnode'],
    ['https://en.wikipedia.org/wiki/Alan_Turing', 'forum-wikipedia'],
    ['https://ar.wikipedia.org/wiki/%D9%85%D8%B5%D8%B1', 'forum-wikipedia'],
    ['https://commons.wikimedia.org/wiki/File:Example.jpg', 'forum-wikimedia-commons'],
    ['https://store.steampowered.com/app/620/Portal_2/', 'forum-steam'],
    ['https://www.imdb.com/title/tt0111161/', 'forum-imdb'],
    ['https://www.quora.com/What-is-the-meaning-of-life', 'forum-quora'],
    ['https://rumble.com/c/Rumble', 'forum-rumble'],
    ['https://www.fortnite.com/news', 'forum-fortnite-news'],
    ['https://www.goodreads.com/book/show/5107.The_Catcher_in_the_Rye', 'forum-goodreads'],
  ])('%s -> %s', (url, id) => {
    expect(adapterFor(url)?.id).toBe(id);
  });

  it.each([
    'https://github.com.evil.com/microsoft/vscode/issues/1',
    'https://evilgithub.com/microsoft/vscode',
    'https://github.com/settings/profile',
    'https://github.com/microsoft',
    'https://gitlab.com.evil.com/a/b',
    'https://notstackoverflow.com/questions/1/x',
    'https://stackoverflow.com.evil.com/questions/1/x',
    'https://evil.stackexchange.com.attacker.io/questions/1/x',
    'https://meta.stackexchange.com/questions/1/x',
    'https://stackoverflow.com/questions/abc',
    'https://news.ycombinator.com.evil.com/item?id=1',
    'https://news.ycombinator.com/item?id=abc',
    'https://news.ycombinator.com/newest',
    'https://lobste.rs.evil.com/s/abcdef',
    'https://dev.to/api/articles',
    'https://xx.wikipedia.org.evil.com/wiki/Alan',
    'https://en.wikipedia.org/wiki/Talk:Alan_Turing',
    'https://en.wikipedia.org/wiki/Special:Random',
    'https://zz.wikipedia.org/wiki/Alan',
    'https://commons.wikimedia.org/wiki/Category:Cats',
    'https://store.steampowered.com.evil.com/app/620',
    'https://store.steampowered.com/app/abc',
    'https://notimdb.com/title/tt0111161/',
    'https://imdb.com.evil.com/title/tt0111161/',
    'https://www.imdb.com/chart/top/',
    'https://evil.com/?u=https://github.com/a/b',
    'https://hashnode.dev.evil.com/post',
  ])('%s does not match', (url) => {
    expect(adapterFor(url)).toBeNull();
  });

  it('keeps every fetch host on the adapter (no generic or lookalike host)', async () => {
    const { FORUM_DEV_ADAPTERS } = await import('../forum-dev.adapters');
    for (const adapter of FORUM_DEV_ADAPTERS) {
      expect(adapter.hosts.length).toBeGreaterThan(0);
      for (const host of adapter.hosts) {
        expect(host).toBe(host.toLowerCase());
        expect(host).not.toContain('*');
      }
    }
    expect(new Set(FORUM_DEV_ADAPTERS.map((a) => a.id)).size).toBe(FORUM_DEV_ADAPTERS.length);
  });
});
