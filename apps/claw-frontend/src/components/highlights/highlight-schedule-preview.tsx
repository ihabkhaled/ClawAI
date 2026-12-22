import { Input } from '@/components/ui/input';
import type { HighlightScheduleFieldsProps } from '@/types/highlight-component.types';

/** Every clip with its publish time, each one editable. */
export function HighlightSchedulePreview({
  schedule,
  t,
}: HighlightScheduleFieldsProps): React.ReactElement | null {
  if (schedule.slots.length === 0) {
    return null;
  }
  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="text-sm font-medium">{t('highlights.schedule.previewTitle')}</legend>
      <p className="text-muted-foreground text-xs">{t('highlights.schedule.previewHint')}</p>
      <ol className="flex flex-col gap-2">
        {schedule.slots.map((slot) => (
          <li
            key={slot.clipId}
            className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3"
          >
            <bdi aria-hidden="true" className="min-w-0 flex-1 truncate text-sm">
              {slot.title}
            </bdi>
            <Input
              type="datetime-local"
              className="sm:w-60"
              aria-label={t('highlights.schedule.timeLabel', { title: slot.title })}
              error={slot.isInvalid}
              value={slot.value}
              onChange={(event) => schedule.setTime(slot.clipId, event.target.value)}
            />
          </li>
        ))}
      </ol>
    </fieldset>
  );
}
