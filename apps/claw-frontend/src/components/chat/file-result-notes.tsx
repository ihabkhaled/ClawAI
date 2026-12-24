import { useTranslation } from '@/lib/i18n';
import type { FileResultNotesProps } from '@/types/file-studio.types';

/** What changed in the conversion and what to check, under a finished file. */
export function FileResultNotes({
  lossNotes,
  notes = [],
}: FileResultNotesProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <>
      {lossNotes && lossNotes.length > 0 ? (
        <div className="text-muted-foreground mt-2 text-xs" data-testid="file-loss-notes">
          <p className="font-medium">{t('chat.fileCard.lossTitle')}</p>
          <ul className="list-disc ps-5">
            {lossNotes.map((note) => (
              <li key={note}>{t(`chat.fileCard.lossNotes.${note}`)}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {notes.length > 0 ? (
        <ul
          className="text-muted-foreground mt-2 list-disc ps-5 text-xs [overflow-wrap:anywhere]"
          data-testid="file-result-notes"
        >
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
