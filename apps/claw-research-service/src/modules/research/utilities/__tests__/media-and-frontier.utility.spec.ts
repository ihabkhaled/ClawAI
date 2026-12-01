import { describe, expect, it, vi } from 'vitest';

import { validateEvidence } from '../../../validation/utilities/validate-evidence.utility';
import { attachCaptions } from '../captions-reader.utility';
import { captionTrackOf, isRefusedCaptionUrl } from '../caption-tracks.utility';
import { frontierShareOf, linkPriority, pickFrontier } from '../crawl-frontier.utility';
import { parseTimedText, transcriptSegments } from '../transcript.utility';
import type { EvidenceItem } from '../../types/evidence-bundle.types';

const VTT = [
  'WEBVTT',
  '',
  '1',
  '00:00:03.000 --> 00:00:06.000',
  '<v Anchor>The annual inflation rate in October fell',
  '',
  '2',
  '00:00:06.000 --> 00:00:09.500',
  'to 24.1 percent, the statistics office said.',
  '',
  '00:01:02.000 --> 00:01:04.000',
  'Food prices rose more slowly this month.',
  '',
].join('\n');

const page = (url: string): EvidenceItem => ({
  id: url,
  title: 'Video page',
  url,
  snippet: 'A short video page about prices.',
  source: 'fetch',
  providerKind: null,
  publishedAt: null,
  fetchedAt: null,
  confidence: 0.8,
});

const HTML = (src: string): string =>
  `<html><body><video><track kind="metadata" src="/m.vtt"><track kind="captions" srclang="en" src="${src}"></video></body></html>`;

describe('timed text', () => {
  it('parses VTT cues into timed sentences with tags removed', () => {
    const segments = transcriptSegments(parseTimedText(VTT));
    expect(segments).toEqual([
      {
        startSec: 3,
        text: 'The annual inflation rate in October fell to 24.1 percent, the statistics office said.',
      },
      { startSec: 62, text: 'Food prices rose more slowly this month.' },
    ]);
  });

  it('parses SRT times and drops the repeated lines of rolling captions', () => {
    const srt = [
      '1',
      '00:00:01,000 --> 00:00:02,000',
      'hello everyone',
      '',
      '2',
      '00:00:02,000 --> 00:00:03,000',
      'hello everyone',
      'welcome back.',
    ].join('\r\n');
    expect(transcriptSegments(parseTimedText(srt))).toEqual([
      { startSec: 1, text: 'hello everyone welcome back.' },
    ]);
  });

  it('stays linear on a hostile caption file', () => {
    const hostile = `WEBVTT\n${'-->'.repeat(40_000)}\n${'<'.repeat(100_000)}`;
    const started = Date.now();
    parseTimedText(hostile);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe('captionTrackOf', () => {
  it("takes the page's captions track, resolved against the page", () => {
    expect(captionTrackOf(HTML('/subs/en.vtt'), 'https://news.example/video/1', ['en'])).toEqual({
      url: 'https://news.example/subs/en.vtt',
      language: 'en',
    });
  });

  it('never takes a YouTube caption endpoint (robots.txt disallows /api/)', () => {
    for (const url of [
      'https://www.youtube.com/api/timedtext?v=x&fmt=vtt',
      'https://youtube.com/captions/x.vtt',
      'https://r1.googlevideo.com/x.vtt',
      'https://youtu.be/x.vtt',
    ]) {
      expect(isRefusedCaptionUrl(url)).toBe(true);
      expect(captionTrackOf(HTML(url), 'https://news.example/v', [])).toBeNull();
    }
    expect(
      captionTrackOf(HTML('https://x.example/api/timedtext.vtt'), 'https://a.example', []),
    ).toBeNull();
  });

  it('ignores non-http sources and files that are not VTT or SRT', () => {
    expect(captionTrackOf(HTML('data:text/vtt,x'), 'https://a.example', [])).toBeNull();
    expect(captionTrackOf(HTML('/captions.json'), 'https://a.example', [])).toBeNull();
  });
});

describe('attachCaptions', () => {
  it('reads at most two tracks, adds a timed transcript, and a claim quoted from it keeps its time', async () => {
    const pages = ['https://a.example/v', 'https://b.example/v', 'https://c.example/v'].map(page);
    const rawByUrl = new Map(pages.map((item) => [item.url, HTML('/en.vtt')]));
    const fetchTrack = vi
      .fn()
      .mockResolvedValue({ content: VTT, finalUrl: 'https://a.example/en.vtt' });
    const toolsUsed: string[] = [];
    const trace: never[] = [];

    await attachCaptions({ pages, rawByUrl, languages: ['en'], fetchTrack, toolsUsed, trace });

    expect(fetchTrack).toHaveBeenCalledTimes(2);
    expect(pages[0]?.snippet).toContain('[0:03] The annual inflation rate');
    expect(pages[0]?.media?.kind).toBe('captions');
    expect(pages[2]?.media).toBeUndefined();
    expect(toolsUsed).toContain('media:captions');

    const validation = validateEvidence({
      topic: 'annual inflation rate October',
      items: [
        {
          id: 'a',
          url: pages[0]?.url ?? '',
          snippet: pages[0]?.snippet ?? '',
          source: 'fetch',
          publishedAt: null,
          segments: pages[0]?.media?.segments ?? [],
        },
      ],
    });
    expect(validation?.claims[0]?.evidence[0]?.timestampSec).toBe(3);
    expect(validation?.claims[0]?.evidence[0]?.quoteVerified).toBe(true);
  });

  it('leaves the page unchanged when the track is refused (robots.txt)', async () => {
    const pages = [page('https://a.example/v')];
    const fetchTrack = vi.fn().mockRejectedValue(new Error('robots disallowed'));
    const trace: never[] = [];

    await attachCaptions({
      pages,
      rawByUrl: new Map([['https://a.example/v', HTML('/en.vtt')]]),
      languages: [],
      fetchTrack,
      toolsUsed: [],
      trace,
    });

    expect(pages[0]?.snippet).toBe('A short video page about prices.');
    expect(pages[0]?.media).toBeUndefined();
    expect(trace).toHaveLength(1);
  });
});

describe('a caption address that redirects', () => {
  it('drops a transcript that ended on a host research never reads', async () => {
    const pages = [page('https://a.example/v')];
    const fetchTrack = vi.fn().mockResolvedValue({
      content: VTT,
      finalUrl: 'https://www.youtube.com/api/timedtext?v=abc',
    });
    const toolsUsed: string[] = [];

    await attachCaptions({
      pages,
      rawByUrl: new Map([['https://a.example/v', HTML('/en.vtt')]]),
      languages: [],
      fetchTrack,
      toolsUsed,
      trace: [],
    });

    expect(pages[0]?.media).toBeUndefined();
    expect(pages[0]?.snippet).toBe('A short video page about prices.');
    expect(toolsUsed).toEqual([]);
  });
});

describe('crawl frontier', () => {
  const topic = new Set(['inflation', 'egypt', 'october', 'rate']);

  it('takes a share of the page budget only from depth 3 in engine mode', () => {
    expect(frontierShareOf(true, 3, 12)).toBe(3);
    expect(frontierShareOf(true, 5, 20)).toBe(5);
    expect(frontierShareOf(true, 2, 8)).toBe(0);
    expect(frontierShareOf(false, 3, 12)).toBe(0);
  });

  it('scores an official on-topic link above an off-topic one, and refuses action links', () => {
    const official = linkPriority('https://www.capmas.gov.eg/inflation-rate-october', topic);
    expect(official).not.toBeNull();
    expect(linkPriority('https://blog.example/about-us', topic)).toBeNull();
    expect(linkPriority('https://x.com/inflation-rate-october', topic)).toBeNull();
    for (const url of [
      'https://site.example/logout?next=inflation-rate',
      'https://site.example/unsubscribe/inflation-rate-october',
      'https://site.example/inflation-rate-october?token=abc',
      'https://site.example/inflation-rate-october.zip',
      'ftp://site.example/inflation-rate-october',
      'https://user:pw@site.example/inflation-rate-october',
    ]) {
      expect(linkPriority(url, topic)).toBeNull();
    }
  });

  it('merges remaining hits and cross-site links, one page per host, never one already seen', () => {
    const hit = {
      ...page('https://hit.example/story'),
      source: 'search' as const,
      confidence: 0.6,
    };
    const picked = pickFrontier({
      hits: [hit],
      pageLinks: [
        {
          from: 'https://news.example/a',
          links: [
            'https://news.example/inflation-rate-october-egypt',
            'https://www.capmas.gov.eg/inflation-rate-october',
            'https://www.capmas.gov.eg/inflation-rate-october-egypt',
            'https://seen.example/inflation-rate-october',
          ],
        },
      ],
      topic,
      seenUrls: ['https://news.example/a', 'https://seen.example/inflation-rate-october'],
      limit: 2,
    });

    expect(picked.map((candidate) => candidate.url)).toEqual([
      'https://www.capmas.gov.eg/inflation-rate-october-egypt',
      'https://hit.example/story',
    ]);
    expect(picked[0]?.parentUrl).toBe('https://news.example/a');
  });
});

describe('links and caption sources a hostile page offers', () => {
  const topic = new Set(['inflation', 'egypt', 'october', 'rate']);
  const internal = [
    'http://127.0.0.1:4016/inflation-rate-october',
    'http://169.254.169.254/inflation-rate-october',
    'http://[::1]/inflation-rate-october',
    'http://[::ffff:7f00:1]/inflation-rate-october',
    'http://2130706433/inflation-rate-october',
    'http://claw-pg-auth:5432/inflation-rate-october',
    'http://localhost/inflation-rate-october',
    'http://metadata.google.internal/inflation-rate-october',
    'http://printer.local/inflation-rate-october',
  ];

  it('never follows a link to an address, a single-label host or an internal name', () => {
    for (const url of internal) {
      expect(linkPriority(url, topic)).toBeNull();
    }
  });

  it('never reads a caption file from such a host', () => {
    for (const url of internal) {
      expect(captionTrackOf(HTML(`${url}.vtt`), 'https://news.example/v', [])).toBeNull();
    }
  });

  it('reads a 300 KB page of broken markdown links quickly', () => {
    const hostile = '[a]('.repeat(40_000) + '['.repeat(100_000);
    const started = Date.now();
    validateEvidence({
      topic: 'annual inflation rate October',
      items: [
        { id: 'a', url: 'https://a.example', snippet: hostile, source: 'fetch', publishedAt: null },
      ],
    });
    expect(Date.now() - started).toBeLessThan(3_000);
  });
});
