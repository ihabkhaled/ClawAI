import type { HighlightResearchListProps } from '@/types/highlight-component.types';
import { safeHighlightWebUrl } from '@/utilities/highlight-link.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/** What research found. Titles are untrusted web text; only http(s) addresses become links. */
export function HighlightResearchList({
  notes,
  t,
}: HighlightResearchListProps): React.ReactElement | null {
  if (notes.length === 0) {
    return null;
  }
  return (
    <details className="text-sm">
      <summary className="touch:min-h-11 cursor-pointer font-medium">
        {t('highlights.job.researchTitle')}
      </summary>
      <ul className="mt-2 space-y-2">
        {notes.map((note) => {
          const url = safeHighlightWebUrl(note.url);
          return (
            <li key={`${note.query}-${note.url ?? note.title}`} className="min-w-0">
              <p dir={resolveTextDirection(note.title)} className="text-start break-words">
                {url === null ? (
                  note.title
                ) : (
                  <a
                    className="underline"
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                  >
                    {note.title}
                  </a>
                )}
              </p>
              <p className="text-muted-foreground text-xs">
                <bdi dir="ltr">{note.host}</bdi>
              </p>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
