import { HighlightSchedulePreview } from '@/components/highlights/highlight-schedule-preview';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  HIGHLIGHT_SCHEDULE_MAX_DAYS_AHEAD,
  HIGHLIGHT_SCHEDULE_MAX_GAP_MINUTES,
  HIGHLIGHT_SCHEDULE_MIN_GAP_MINUTES,
  HIGHLIGHT_SCHEDULE_MIN_LEAD_MINUTES,
  HIGHLIGHT_SCHEDULE_PROBLEM_KEYS,
  HIGHLIGHT_SCHEDULE_PUBLIC_NOTE_ID,
} from '@/constants/highlight-schedule.constants';
import { HighlightPublishTiming } from '@/enums/highlight.enum';
import type { HighlightScheduleFieldsProps } from '@/types/highlight-component.types';

/** When the upload goes public: at once, or at spaced times the user can change one by one. */
export function HighlightScheduleFields({
  schedule,
  t,
}: HighlightScheduleFieldsProps): React.ReactElement {
  return (
    <div className="flex flex-col gap-3">
      <div className="space-y-1">
        <label htmlFor="highlight-schedule-timing" className="text-sm font-medium">
          {t('highlights.schedule.whenLabel')}
        </label>
        <Select
          name="highlight-schedule-timing"
          value={schedule.timing}
          onValueChange={(value) => {
            const next = Object.values(HighlightPublishTiming).find((item) => item === value);
            if (next !== undefined) {
              schedule.setTiming(next);
            }
          }}
        >
          <SelectTrigger id="highlight-schedule-timing">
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
      {schedule.isScheduled ? (
        <div className="border-border flex flex-col gap-3 rounded-lg border p-3">
          <div className="space-y-1 text-sm">
            <p id={HIGHLIGHT_SCHEDULE_PUBLIC_NOTE_ID} className="font-medium">
              {t('highlights.schedule.publicNote')}
            </p>
            <p className="text-muted-foreground text-xs">{t('highlights.schedule.uploadNote')}</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <label htmlFor="highlight-schedule-start" className="text-sm font-medium">
                {t('highlights.schedule.startLabel')}
              </label>
              <Input
                id="highlight-schedule-start"
                type="datetime-local"
                value={schedule.start}
                onChange={(event) => schedule.setStart(event.target.value)}
                aria-describedby="highlight-schedule-zone highlight-schedule-start-hint"
              />
              <p id="highlight-schedule-zone" className="text-muted-foreground text-xs">
                {t('highlights.schedule.timeZone', { zone: schedule.timeZone })}
              </p>
              <p id="highlight-schedule-start-hint" className="text-muted-foreground text-xs">
                {t('highlights.schedule.startHint', {
                  lead: HIGHLIGHT_SCHEDULE_MIN_LEAD_MINUTES,
                  days: HIGHLIGHT_SCHEDULE_MAX_DAYS_AHEAD,
                })}
              </p>
            </div>
            <div className="space-y-1">
              <label htmlFor="highlight-schedule-gap" className="text-sm font-medium">
                {t('highlights.schedule.gapLabel')}
              </label>
              <Input
                id="highlight-schedule-gap"
                type="number"
                inputMode="numeric"
                min={HIGHLIGHT_SCHEDULE_MIN_GAP_MINUTES}
                max={HIGHLIGHT_SCHEDULE_MAX_GAP_MINUTES}
                value={schedule.gap}
                onChange={(event) => schedule.setGap(event.target.value)}
                aria-describedby="highlight-schedule-gap-hint"
              />
              <p id="highlight-schedule-gap-hint" className="text-muted-foreground text-xs">
                {t('highlights.schedule.gapHint', { max: HIGHLIGHT_SCHEDULE_MAX_GAP_MINUTES })}
              </p>
            </div>
          </div>
          <HighlightSchedulePreview schedule={schedule} t={t} />
          {schedule.problem === null ? null : (
            <p role="alert" className="text-destructive text-sm">
              {t(HIGHLIGHT_SCHEDULE_PROBLEM_KEYS[schedule.problem])}
            </p>
          )}
        </div>
      ) : null}
    </div>
  );
}
