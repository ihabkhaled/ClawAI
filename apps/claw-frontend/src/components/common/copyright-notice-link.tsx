import { COPYRIGHT_NOTICE, COPYRIGHT_NOTICE_COMPACT, COPYRIGHT_URL } from '@claw/shared-constants';

import { CopyrightNoticeVariant } from '@/enums/copyright-notice-variant.enum';
import { cn } from '@/lib/utils';
import type { CopyrightNoticeLinkProps } from '@/types/component.types';

/**
 * The markup of the copyright notice. The words "All rights reserved" arrive as a prop so the root
 * crash page, which renders outside the language provider, can use it too.
 */
export function CopyrightNoticeLink({
  rightsLabel,
  variant = CopyrightNoticeVariant.FULL,
  className,
}: CopyrightNoticeLinkProps): React.ReactElement {
  const compact = variant === CopyrightNoticeVariant.COMPACT;

  return (
    <a
      href={COPYRIGHT_URL}
      target="_blank"
      rel="noopener noreferrer"
      title={`${COPYRIGHT_NOTICE} ${rightsLabel}`}
      data-copyright-notice={variant}
      className={cn(
        'text-muted-foreground hover:text-foreground focus-visible:ring-primary/40 inline-block min-h-6 max-w-full rounded-sm py-1 leading-4 font-normal tracking-normal normal-case outline-none focus-visible:ring-2',
        compact ? 'touch:text-xs truncate-fixed text-[10px] max-[359px]:!text-[10px]' : 'text-xs',
        className,
      )}
    >
      {/* The holder's line reads left to right in every language. */}
      <bdi dir="ltr">{compact ? COPYRIGHT_NOTICE_COMPACT : COPYRIGHT_NOTICE}</bdi>
      {compact ? null : ` ${rightsLabel}`}
    </a>
  );
}
