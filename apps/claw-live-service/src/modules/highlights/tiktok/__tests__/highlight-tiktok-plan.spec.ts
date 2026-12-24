import { planHighlightTiktokTimes } from '../utilities/highlight-tiktok-plan.utility';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = new Date('2026-12-22T10:00:00Z');
const RULES = { graceMs: 5 * MINUTE, maxGapMs: HOUR, dailyLimit: 15 };

const at = (minutes: number): Date => new Date(NOW.getTime() + minutes * MINUTE);
const spaced = (count: number, gap: number, start = 0): { id: string; publishAt: Date }[] =>
  Array.from({ length: count }, (_value, index) => ({
    id: `p${String(index)}`,
    publishAt: at(start + index * gap),
  }));
const minutes = (times: ReadonlyMap<string, Date>): number[] =>
  [...times.values()].map((time) => (time.getTime() - NOW.getTime()) / MINUTE);

describe('TikTok post times', () => {
  it('leaves a schedule that breaks no rule as it is', () => {
    const times = planHighlightTiktokTimes(spaced(3, 30), [], RULES, NOW);

    expect(minutes(times)).toEqual([0, 30, 60]);
  });

  it('rolls posts over the daily cap to the next day at the same pace', () => {
    const times = minutes(planHighlightTiktokTimes(spaced(18, 30), [], RULES, NOW));

    expect(times.slice(0, 15)).toEqual(Array.from({ length: 15 }, (_v, index) => index * 30));
    expect(times.slice(15)).toEqual([DAY / MINUTE, DAY / MINUTE + 30, DAY / MINUTE + 60]);
  });

  it('counts posts already sent in the last 24 hours against the cap', () => {
    const sent = Array.from({ length: 15 }, (_v, index) => at(-600 + index * 10));

    const times = planHighlightTiktokTimes(spaced(2, 30), sent, RULES, NOW);

    expect(minutes(times)).toEqual([DAY / MINUTE - 600, DAY / MINUTE - 590 + 20]);
  });

  it('never publishes a backlog in a burst: the whole queue moves later', () => {
    const later = new Date(NOW.getTime() + 5 * HOUR);

    const times = planHighlightTiktokTimes(spaced(4, 30), [], RULES, later);

    expect(minutes(times)).toEqual([300, 330, 360, 390]);
  });

  it('keeps a post inside the grace time where it is', () => {
    const times = planHighlightTiktokTimes(spaced(2, 30), [], RULES, at(4));

    expect(minutes(times)).toEqual([0, 30]);
  });

  it('closes the gap a cancelled post left: never more than the maximum', () => {
    const left = [
      { id: 'a', publishAt: at(10) },
      { id: 'd', publishAt: at(190) },
      { id: 'e', publishAt: at(220) },
    ];

    const times = planHighlightTiktokTimes(left, [], RULES, NOW);

    // The later ones keep the pace the user chose.
    expect(minutes(times)).toEqual([10, 70, 100]);
  });

  it('brings a lone far-away post to within the maximum of now', () => {
    const times = planHighlightTiktokTimes([{ id: 'z', publishAt: at(600) }], [], RULES, NOW);

    expect(minutes(times)).toEqual([60]);
  });

  it('keeps one minute between two posts of one account', () => {
    const same = [
      { id: 'a', publishAt: at(0) },
      { id: 'b', publishAt: at(0) },
    ];

    expect(minutes(planHighlightTiktokTimes(same, [], RULES, NOW))).toEqual([0, 1]);
  });

  it('is stable: planning its own answer changes nothing', () => {
    const first = planHighlightTiktokTimes(spaced(20, 45), [], RULES, NOW);
    const again = planHighlightTiktokTimes(
      [...first].map(([id, publishAt]) => ({ id, publishAt })),
      [],
      RULES,
      NOW,
    );

    expect(minutes(again)).toEqual(minutes(first));
  });
});
