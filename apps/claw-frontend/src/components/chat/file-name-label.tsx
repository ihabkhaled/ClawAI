import { cn } from '@/lib/utils';
import type { FileNameLabelProps } from '@/types/file-name.types';
import { displayFileName } from '@/utilities/file-card.utility';

/**
 * A file name on ONE clipped line on every screen, the full name on hover. `truncate-fixed`, not `truncate`: on touch
 * screens `truncate` wraps anywhere, which broke a long name into one syllable per line inside a fixed-height tile
 * (owner report 2026-11-28). The type icon beside it still says what kind of file it is. Hidden direction marks are
 * left out: they can make a program read as a picture. As wide as the name (`w-fit`), so a name in the other writing
 * direction still starts beside its icon.
 */
export function FileNameLabel({ filename, className }: FileNameLabelProps): React.ReactElement {
  const name = displayFileName(filename);
  return (
    <span
      className={cn('truncate-fixed block w-fit max-w-full min-w-0', className)}
      title={name}
      dir="auto"
    >
      {name}
    </span>
  );
}
