#!/usr/bin/env node
// Turns the private seed catalogue (CATALOG-SEED.md, git-ignored) into the sites JSON the probe reads.
//   node seed-to-sites.mjs <CATALOG-SEED.md> <sites.json>
// The output folder must be git-ignored. The committed catalogue belongs to the dr-catalog slice, not to this tool.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Part 1 lists platform NAMES; the domain each one lives on is public knowledge and is written here once. */
export const PLATFORM_DOMAINS = {
  Facebook: 'facebook.com',
  Instagram: 'instagram.com',
  Threads: 'threads.com',
  'X / Twitter': 'x.com',
  YouTube: 'youtube.com',
  TikTok: 'tiktok.com',
  LinkedIn: 'linkedin.com',
  Reddit: 'reddit.com',
  Pinterest: 'pinterest.com',
  'Snapchat public': 'snapchat.com',
  'Telegram public channels': 't.me',
  'WhatsApp Channels': 'whatsapp.com',
  Discord: 'discord.com',
  Twitch: 'twitch.tv',
  Kick: 'kick.com',
  Rumble: 'rumble.com',
  Odysee: 'odysee.com',
  BitChute: 'bitchute.com',
  Dailymotion: 'dailymotion.com',
  Vimeo: 'vimeo.com',
  Medium: 'medium.com',
  Substack: 'substack.com',
  'WordPress.com': 'wordpress.com',
  Blogger: 'blogger.com',
  Tumblr: 'tumblr.com',
  Ghost: 'ghost.org',
  Quora: 'quora.com',
  'Stack Exchange': 'stackexchange.com',
  'Hacker News': 'news.ycombinator.com',
  Lobsters: 'lobste.rs',
  'Product Hunt': 'producthunt.com',
  'GitHub Discussions': 'github.com',
  Mastodon: 'mastodon.social',
  Bluesky: 'bsky.app',
  Nostr: 'nostr.com',
  Lemmy: 'lemmy.world',
  PeerTube: 'framatube.org',
  Pixelfed: 'pixelfed.social',
  Misskey: 'misskey.io',
  Gab: 'gab.com',
  'Truth Social': 'truthsocial.com',
  Minds: 'minds.com',
  Gettr: 'gettr.com',
  Parler: 'parler.com',
  VK: 'vk.com',
  'OK.ru': 'ok.ru',
  Weibo: 'weibo.com',
  Douyin: 'douyin.com',
  Bilibili: 'bilibili.com',
  Xiaohongshu: 'xiaohongshu.com',
  Zhihu: 'zhihu.com',
  'WeChat public articles': 'mp.weixin.qq.com',
  'Baidu Tieba': 'tieba.baidu.com',
  'LINE Voom': 'line.me',
  'Naver Blog': 'blog.naver.com',
  'Naver Cafe': 'cafe.naver.com',
  Daum: 'daum.net',
  KakaoStory: 'story.kakao.com',
  'note.com': 'note.com',
  Hatena: 'hatena.ne.jp',
  '5ch': '5ch.net',
  Pixiv: 'pixiv.net',
  Niconico: 'nicovideo.jp',
  ShareChat: 'sharechat.com',
  Moj: 'mojapp.in',
  Koo: 'kooapp.com',
  Josh: 'myjosh.in',
  Likee: 'likee.video',
  Kwai: 'kwai.com',
  Flickr: 'flickr.com',
  Imgur: 'imgur.com',
  '9GAG': '9gag.com',
  DeviantArt: 'deviantart.com',
  Behance: 'behance.net',
  Dribbble: 'dribbble.com',
  SoundCloud: 'soundcloud.com',
  Goodreads: 'goodreads.com',
  Letterboxd: 'letterboxd.com',
  'IMDb reviews': 'imdb.com',
  Trustpilot: 'trustpilot.com',
  Yelp: 'yelp.com',
  TripAdvisor: 'tripadvisor.com',
  Glassdoor: 'glassdoor.com',
  Disqus: 'disqus.com',
  Wattpad: 'wattpad.com',
  'dev.to': 'dev.to',
  Hashnode: 'hashnode.com',
  'Patreon public posts': 'patreon.com',
  'Ko-fi': 'ko-fi.com',
  Nextdoor: 'nextdoor.com',
  Clubhouse: 'joinclubhouse.com',
  BeReal: 'bereal.com',
  'Steam Community': 'steamcommunity.com',
  '4chan': '4chan.org',
};
const PROTOCOLS = { 'bsky.app': ['atproto'] };
const DOMAIN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+(\/[\w\-./]*)?$/u;
const LABEL = /(?:^|\s)(Local|Mainstream|Independent[^:]*|Languages):/gu;

function addSite(
  map,
  {
    domain,
    name,
    country,
    languages,
    sourceType,
    lane,
    unverified,
    blockedAtHome,
    seedRoute,
    homePath,
  },
) {
  const entry = map.get(domain) ?? {
    domain,
    name: name ?? domain,
    countries: [],
    languages: [],
    sourceType,
    lane,
    unverified: false,
    blockedAtHome: false,
  };
  if (country !== undefined && !entry.countries.includes(country)) {
    entry.countries.push(country);
  }
  for (const language of languages ?? []) {
    if (!entry.languages.includes(language)) {
      entry.languages.push(language);
    }
  }
  entry.unverified = entry.unverified || unverified === true;
  entry.blockedAtHome = entry.blockedAtHome || blockedAtHome === true;
  if (seedRoute !== undefined) {
    entry.seedRoute = seedRoute;
  }
  if (PROTOCOLS[domain] !== undefined) {
    entry.protocols = PROTOCOLS[domain];
  }
  if (homePath === undefined) {
    entry.bare = true;
    delete entry.sampleUrls;
  } else if (entry.sampleUrls === undefined && entry.bare !== true) {
    entry.sampleUrls = { home: `https://${domain}${homePath}` };
  }
  map.set(domain, entry);
}

function domainTokens(segment) {
  const tokens = [];
  for (const raw of segment.split(/[,;]/u)) {
    const blocked = /\(blocked\)/iu.test(raw);
    const word =
      raw
        .replace(/\([^)]*\)/gu, ' ')
        .trim()
        .split(/\s+/u)[0] ?? '';
    const unverified = /\?+\.?$/u.test(word);
    const cleaned = word.replace(/[?.]+$/u, '').toLowerCase();
    if (DOMAIN.test(cleaned)) {
      const slash = cleaned.indexOf('/');
      tokens.push({
        domain: slash === -1 ? cleaned : cleaned.slice(0, slash),
        homePath: slash === -1 ? undefined : cleaned.slice(slash),
        unverified,
        blocked,
      });
    }
  }
  return tokens;
}

export function parseSeed(markdown) {
  const sites = new Map();
  const lines = markdown.split(/\r?\n/u);
  let part = 0;
  let inWorldTargets = false;
  for (const line of lines) {
    if (/^## Part 1/u.test(line)) {
      part = 1;
    } else if (/^## Part 2/u.test(line)) {
      part = 2;
    } else if (/^## Part [34]/u.test(line)) {
      part = 0;
    }
    if (/^### World independent/u.test(line)) {
      inWorldTargets = true;
      continue;
    }
    if (/^#{2,3} /u.test(line)) {
      inWorldTargets = false;
    }
    if (part === 1 && inWorldTargets && line.trim() !== '') {
      for (const token of domainTokens(line)) {
        addSite(sites, {
          domain: token.domain,
          country: 'WORLD',
          sourceType: 'news',
          lane: 'independent',
          unverified: token.unverified,
          homePath: token.homePath,
        });
      }
    } else if (part === 1) {
      const cells = line.split('|').map((cell) => cell.trim());
      const domain = /^\d+$/u.test(cells[1] ?? '') ? PLATFORM_DOMAINS[cells[2]] : undefined;
      if (domain !== undefined) {
        addSite(sites, {
          domain,
          name: cells[2],
          country: 'WORLD',
          sourceType: cells[3],
          lane: 'platform',
          seedRoute: cells[4],
        });
      }
    } else if (part === 2) {
      const head = /^- \*\*([^*]+)\*\* — (.*)$/u.exec(line);
      if (head === null) {
        continue;
      }
      const country = head[1].trim();
      const body = head[2];
      const marks = [...body.matchAll(LABEL)].map((match) => ({
        label: match[1],
        at: match.index,
        end: match.index + match[0].length,
      }));
      if (marks.length === 0) {
        for (const token of domainTokens(body)) {
          addSite(sites, {
            domain: token.domain,
            country,
            sourceType: 'news',
            lane: 'regional',
            unverified: token.unverified,
            homePath: token.homePath,
          });
        }
        continue;
      }
      const languages = [];
      const found = [];
      for (const [index, mark] of marks.entries()) {
        const text = body.slice(mark.end, marks[index + 1]?.at ?? body.length);
        if (mark.label === 'Languages') {
          languages.push(
            ...text
              .replace(/\.\s*$/u, '')
              .split(',')
              .map((language) => language.trim())
              .filter(Boolean),
          );
        } else {
          const lane = mark.label.startsWith('Independent')
            ? 'independent'
            : mark.label.toLowerCase();
          for (const token of domainTokens(text)) {
            found.push({ ...token, lane, laneBlocked: /blocked/iu.test(mark.label) });
          }
        }
      }
      for (const token of found) {
        addSite(sites, {
          domain: token.domain,
          country,
          languages,
          sourceType: token.lane === 'local' ? 'community' : 'news',
          lane: token.lane,
          unverified: token.unverified,
          blockedAtHome: token.blocked || token.laneBlocked,
          homePath: token.homePath,
        });
      }
    }
  }
  return [...sites.values()].map((entry) => {
    const site = { ...entry };
    delete site.bare;
    return site;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [seed, out] = process.argv.slice(2);
  if (!seed || !out) {
    process.stderr.write(
      'usage: node seed-to-sites.mjs <CATALOG-SEED.md> <sites.json>   (write into a git-ignored folder)\n',
    );
    process.exit(2);
  }
  const sites = parseSeed(readFileSync(seed, 'utf8'));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(sites, null, 2)}\n`);
  process.stdout.write(`${sites.length} sites written to ${out}\n`);
}
