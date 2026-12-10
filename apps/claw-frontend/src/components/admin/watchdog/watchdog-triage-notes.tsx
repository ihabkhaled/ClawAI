import type { ReactElement } from 'react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { WATCHDOG_NOTE_MAX_LENGTH } from '@/constants/watchdog-triage.constants';
import type { WatchdogTriageNotesProps } from '@/types/watchdog-triage.types';
import { formatDateTimeSafe } from '@/utilities';

export function WatchdogTriageNotes({
  notes,
  note,
  disabled,
  t,
}: WatchdogTriageNotesProps): ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <h4 className="font-medium">{t('adminWatchdog.triage.notes.title')}</h4>
      {notes.length === 0 ? (
        <p className="text-muted-foreground">{t('adminWatchdog.triage.notes.empty')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {notes.map((item) => (
            <li key={item.id} className="bg-card border-border min-w-0 rounded-md border p-2">
              <p dir="auto" className="[overflow-wrap:anywhere] whitespace-pre-wrap">
                {item.text}
              </p>
              <p className="text-muted-foreground mt-1 [overflow-wrap:anywhere]">
                {t('adminWatchdog.triage.byline', {
                  author: item.authorId,
                  time: formatDateTimeSafe(item.at),
                })}
              </p>
            </li>
          ))}
        </ul>
      )}
      <Textarea
        dir="auto"
        rows={2}
        value={note.draft}
        maxLength={WATCHDOG_NOTE_MAX_LENGTH}
        disabled={disabled}
        aria-label={t('adminWatchdog.triage.notes.label')}
        placeholder={t('adminWatchdog.triage.notes.label')}
        onChange={(event) => note.setDraft(event.target.value)}
      />
      <Button
        type="button"
        size="sm"
        className="touch:min-h-11 self-start"
        onClick={note.submit}
        disabled={disabled || !note.canSubmit}
        isLoading={note.isPending}
      >
        {t('adminWatchdog.triage.notes.add')}
      </Button>
    </div>
  );
}
