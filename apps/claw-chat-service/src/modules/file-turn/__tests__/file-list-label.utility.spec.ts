import { describe, expect, it } from 'vitest';

import { DAY_FORMAT } from '../constants/file-list-label.constants';
import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { fileLabels } from '../utilities/file-list-label.utility';

const NOW = new Date('2026-12-22T12:00:00Z');
const item = (
  filename: string,
  createdAt?: string,
  sizeBytes = 1_200_000,
): { filename: string; createdAt?: string; sizeBytes: number } => ({
  filename,
  sizeBytes,
  ...(createdAt === undefined ? {} : { createdAt }),
});
const LOCALES = Object.keys(FILE_TURN_REPLIES) as (keyof typeof FILE_TURN_REPLIES)[];

describe('files in a "which one?" list', () => {
  it('shows only the name when it is the only one', () => {
    expect(
      fileLabels([item('a.pdf', '2026-12-05'), item('b.pdf', '2026-12-05')], 'en', NOW),
    ).toEqual(['a.pdf', 'b.pdf']);
  });

  it('adds the day to files of one name, whatever its capitals, and leaves the others alone', () => {
    const items = [
      item('images.pdf', '2026-12-05'),
      item('b.pdf'),
      item('Images.pdf', '2026-12-21'),
    ];
    expect(fileLabels(items, 'en', NOW)).toEqual([
      'images.pdf (Dec 5, 2026)',
      'b.pdf',
      'Images.pdf (Dec 21, 2026)',
    ]);
  });

  it('adds the size when they came on one day', () => {
    const items = [
      item('images.pdf', '2026-12-21T08:00:00Z', 1_200_000),
      item('images.pdf', '2026-12-21T09:00:00Z', 34_000),
    ];
    expect(fileLabels(items, 'en', NOW)).toEqual([
      'images.pdf (Dec 21, 2026, 1.2 MB)',
      'images.pdf (Dec 21, 2026, 34 kB)',
    ]);
  });

  it('adds how long ago when day and size are the same', () => {
    const items = [
      item('images.pdf', '2026-12-22T09:00:00Z'),
      item('images.pdf', '2026-12-22T11:20:00Z'),
    ];
    expect(fileLabels(items, 'en', NOW)).toEqual([
      'images.pdf (Dec 22, 2026, 1.2 MB, 3 hours ago)',
      'images.pdf (Dec 22, 2026, 1.2 MB, 40 minutes ago)',
    ]);
  });

  it('says "now" for a file made in this minute, not "0 minutes ago"', () => {
    const items = [
      item('images.pdf', '2026-12-22T11:59:30Z'),
      item('images.pdf', '2026-12-22T11:20:00Z'),
    ];
    expect(fileLabels(items, 'en', NOW)[0]).toBe('images.pdf (Dec 22, 2026, 1.2 MB, now)');
    expect(fileLabels(items, 'ar', NOW)[0]).toMatch(/الآن\)$/u);
  });

  it('goes by the size when file-service gave no day, or one nobody can read', () => {
    const items = [item('images.pdf', undefined, 900), item('images.pdf', 'soon', 5_000_000)];
    expect(fileLabels(items, 'en', NOW)).toEqual(['images.pdf (900 byte)', 'images.pdf (5 MB)']);
  });

  it.each(LOCALES)('tells two of them apart in %s, in its own words', (locale) => {
    const days = [item('images.pdf', '2026-12-05'), item('images.pdf', '2026-12-21')];
    const [first, second] = fileLabels(days, locale, NOW);
    expect(first).not.toBe(second);
    const day = new Intl.DateTimeFormat(locale, DAY_FORMAT);
    expect(first).toBe(`images.pdf (${day.format(new Date('2026-12-05'))})`);
    expect(first).not.toMatch(/undefined|NaN|Invalid/u);
  });
});
