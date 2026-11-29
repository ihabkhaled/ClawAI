// Time budgets for every reader of untrusted text in the media package and the egress guard
// (rules/08 item 7): the probe line, ffprobe JSON, ffmpeg and yt-dlp stderr, pasted links, tokens,
// stored paths and proxy request lines.

import {
  parseConnectTarget,
  parseForwardTarget,
} from '../../../sources/utilities/egress-target.utility';
import { HighlightAssetKind } from '../../../../generated/prisma';
import { highlightDownloadProgress } from '../utilities/highlight-download.utility';
import { parseHighlightFfprobe } from '../utilities/highlight-ffprobe-parse.utility';
import { highlightAssetPath } from '../utilities/highlight-media-path.utility';
import {
  cleanHighlightTitle,
  parseHighlightProbeOutput,
} from '../utilities/highlight-probe-parse.utility';
import {
  highlightProbeTokenKey,
  readHighlightProbeTokenClaims,
} from '../utilities/highlight-probe-token.utility';
import { createHighlightScanParser } from '../utilities/highlight-scan-parser.utility';
import { parseHighlightSource } from '../utilities/highlight-source-url.utility';
import {
  highlightErrorLines,
  highlightYtdlpErrorCode,
  keepHighlightErrorLine,
} from '../utilities/highlight-ytdlp-error.utility';

const BUDGET_MS = 500;
const SIZE = 1_000_000;

const PUMPS = [
  'a',
  ' ',
  '[',
  ']',
  '.',
  '/',
  '%',
  ':',
  'fragment ',
  'fragments ',
  'log ',
  'sign ',
  'timed ',
  'not available from your ',
  'has been ',
  'age',
  '[a] ',
  'black_start:',
  'lavfi.scd.time: ',
  'a.',
  '1.',
  '😀',
  '\u202E',
];

function timed(work: () => void): number {
  const started = performance.now();
  work();
  return performance.now() - started;
}

function swallow(work: () => unknown): void {
  try {
    work();
  } catch {
    // The refusal is the expected answer; only the time matters here.
  }
}

describe('hostile input time budgets', () => {
  it.each(PUMPS)('stays linear on a megabyte of %j', (pump) => {
    const text = pump.repeat(Math.ceil(SIZE / pump.length));
    const elapsed = timed(() => {
      swallow(() => parseHighlightProbeOutput(text, 10));
      swallow(() => parseHighlightProbeOutput(JSON.stringify({ title: text, duration: 5 }), 10));
      swallow(() => cleanHighlightTitle(text));
      swallow(() => parseHighlightFfprobe(text, 1n));
      swallow(() => parseHighlightSource(text));
      swallow(() => parseHighlightSource(`https://${text}`));
      swallow(() =>
        readHighlightProbeTokenClaims(text, 'u', highlightProbeTokenKey('k'), new Date()),
      );
      swallow(() => highlightAssetPath('/v', 'j', HighlightAssetKind.SOURCE, `work/j/${text}`));
      swallow(() => parseConnectTarget(text));
      swallow(() => parseConnectTarget(`${text}:443`));
      swallow(() => parseForwardTarget(`http://${text}`));
      swallow(() => highlightDownloadProgress(1n, text));
    });
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });

  it.each(PUMPS)('reads the largest allowed tool output of %j in time', (pump) => {
    const fill = (size: number): string => pump.repeat(Math.floor(size / pump.length));
    const elapsed = timed(() => {
      swallow(() => parseHighlightProbeOutput(fill(64 * 1024), 10));
      swallow(() => parseHighlightProbeOutput(JSON.stringify({ title: fill(19_000) }), 10));
      swallow(() => parseHighlightFfprobe(fill(256 * 1024), 1n));
    });
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });

  it.each(PUMPS)('classifies capped error lines of %j in time', (pump) => {
    // The wrapper cuts a line at 4096 characters and only 12 lines are kept.
    const line = `ERROR: ${pump.repeat(Math.ceil(SIZE / pump.length))}`;
    let lines: string[] = [];
    const elapsed = timed(() => {
      for (let index = 0; index < 100; index += 1) lines = keepHighlightErrorLine(lines, line);
      highlightYtdlpErrorCode('https://www.youtube.com/watch?v=jNQXAC9IVRw', lines);
      highlightErrorLines(`${line}\n`.repeat(3));
    });
    expect(lines).toHaveLength(12);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });

  it.each(PUMPS)('reads 200 000 hostile filter lines of %j in time', (pump) => {
    const parser = createHighlightScanParser(300_000);
    const tags = [
      '[Parsed_metadata_1 @ 0x1] ',
      '[Parsed_ametadata_1 @ 0x1] ',
      '[scdet @ 0x1] ',
      '[blackdetect @ 0x1] ',
      '[freezedetect @ 0x1] ',
      '[silencedetect @ 0x1] ',
      '[',
      '    title : ',
    ];
    const lines = tags.map((tag) => `${tag}${pump.repeat(50)}`);
    const elapsed = timed(() => {
      for (let index = 0; index < 200_000; index += 1) parser.push(lines[index % lines.length]!);
      parser.signals(0);
    });
    expect(elapsed).toBeLessThan(2000);
  });

  it('folds thousands of overlapping ranges without squaring them', () => {
    const parser = createHighlightScanParser(300_000);
    const elapsed = timed(() => {
      for (let index = 0; index < 5000; index += 1) {
        parser.push(`[silencedetect @ 0x1] silence_start: ${String(index % 300)}`);
        parser.push(`[silencedetect @ 0x1] silence_end: ${String((index % 300) + 1)}`);
      }
      parser.signals(0);
    });
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });
});
