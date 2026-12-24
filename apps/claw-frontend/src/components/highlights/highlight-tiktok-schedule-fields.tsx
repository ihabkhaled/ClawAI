import { HighlightSchedulePreview } from '@/components/highlights/highlight-schedule-preview';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { HIGHLIGHT_SCHEDULE_MIN_GAP_MINUTES } from '@/constants/highlight-schedule.constants';
import { HIGHLIGHT_TIKTOK_SCHEDULE_PROBLEM_KEYS } from '@/constants/highlight-tiktok.constants';
import { HighlightPublishTiming } from '@/enums/highlight.enum';
import { useHighlightTiktokRollOver } from '@/hooks/highlights/use-highlight-tiktok-roll-over';
import type { HighlightTiktokSectionProps } from '@/types/highlight-tiktok.types';

/** Post now or later, the gap between videos, every time, and the server's two limits. */
export function HighlightTiktokScheduleFields({
  dialog,
}: HighlightTiktokSectionProps): React.ReactElement | null {
  const { t, schedule, creator } = dialog;
  const noteFor = useHighlightTiktokRollOver(schedule.slots);
  if (creator === null) {
    return null;
  }
  const { limits } = creator;
  const hasSeveral = schedule.slots.length > 1;
  return (
    <div className="flex flex-col gap-3">
      <div className="space-y-1">
        <label htmlFor="highlight-tiktok-timing" className="text-sm font-medium">
          {t('highlights.schedule.whenLabel')}
        </label>
        <Select
          name="highlight-tiktok-timing"
          value={schedule.timing}
          onValueChange={(value) => {
            const next = Object.values(HighlightPublishTiming).find((item) => item === value);
            if (next !== undefined) {
              schedule.setTiming(next);
            }
          }}
        >
          <SelectTrigger id="highlight-tiktok-timing">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={HighlightPublishTiming.NOW}>
              {t('highlights.schedule.now')}
            </SelectItem>
            <SelectItem value={HighlightPublishTiming.SCHEDULE}>
              {t('highlights.schedule.later')}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      {schedule.isScheduled || hasSeveral ? (
        <div className="border-border flex flex-col gap-3 rounded-lg border p-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {schedule.isScheduled ? (
              <div className="space-y-1">
                <label htmlFor="highlight-tiktok-start" className="text-sm font-medium">
                  {t('highlights.tiktok.startLabel')}
                </label>
                <Input
                  id="highlight-tiktok-start"
                  type="datetime-local"
                  value={schedule.start}
                  onChange={(event) => schedule.setStart(event.target.value)}
                  aria-describedby="highlight-tiktok-zone highlight-tiktok-start-hint"
                />
                <p id="highlight-tiktok-zone" className="text-muted-foreground text-xs">
                  {t('highlights.schedule.timeZone', { zone: schedule.timeZone })}
                </p>
                <p id="highlight-tiktok-start-hint" className="text-muted-foreground text-xs">
                  {t('highlights.tiktok.startHint', {
                    minutes: limits.maxGapMinutes,
                    hours: limits.maxHoldHours,
                  })}
                </p>
              </div>
            ) : null}
            {hasSeveral ? (
              <div className="space-y-1">
                <label htmlFor="highlight-tiktok-gap" className="text-sm font-medium">
                  {t('highlights.schedule.gapLabel')}
                </label>
                <Input
                  id="highlight-tiktok-gap"
                  type="number"
                  inputMode="numeric"
                  min={HIGHLIGHT_SCHEDULE_MIN_GAP_MINUTES}
                  max={limits.maxGapMinutes}
                  value={schedule.gap}
                  onChange={(event) => schedule.setGap(event.target.value)}
                  aria-describedby="highlight-tiktok-gap-hint"
                />
                <p id="highlight-tiktok-gap-hint" className="text-muted-foreground text-xs">
                  {t('highlights.schedule.gapHint', { max: limits.maxGapMinutes })}
                </p>
              </div>
            ) : null}
          </div>
          <HighlightSchedulePreview
            schedule={schedule}
            t={t}
            titleKey="highlights.tiktok.previewTitle"
            hintKey="highlights.tiktok.previewHint"
            timeLabelKey="highlights.tiktok.timeLabel"
            noteFor={noteFor}
          />
          <div className="text-muted-foreground space-y-1 text-xs">
            <p>{t('highlights.tiktok.holdRule', { minutes: limits.maxGapMinutes })}</p>
            <p>
              {t('highlights.tiktok.dailyRule', {
                limit: limits.dailyPostLimit,
                used: limits.postsInLast24Hours,
              })}
            </p>
          </div>
        </div>
      ) : null}
      {schedule.problem === null ? null : (
        <p role="alert" className="text-destructive text-sm">
          {t(HIGHLIGHT_TIKTOK_SCHEDULE_PROBLEM_KEYS[schedule.problem], {
            minutes: limits.maxGapMinutes,
            hours: limits.maxHoldHours,
          })}
        </p>
      )}
    </div>
  );
}
