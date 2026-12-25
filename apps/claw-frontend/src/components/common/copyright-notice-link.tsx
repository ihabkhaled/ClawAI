import { COPYRIGHT_NOTICE, COPYRIGHT_NOTICE_COMPACT, COPYRIGHT_URL } from '@claw/shared-constants';

import { APP_VERSION } from '@/constants';
import { CopyrightNoticeVariant } from '@/enums/copyright-notice-variant.enum';
import { cn } from '@/lib/utils';
import type { CopyrightNoticeLinkProps } from '@/types/component.types';

/**
 * The markup of the copyright notice, with the running app version beside it. The translated words
 * arrive as props so the root crash page, which renders outside the language provider, can use it too.
 */
export function CopyrightNoticeLink({
  rightsLabel,
  versionTitle,
  variant = CopyrightNoticeVariant.FULL,
  className,
}: CopyrightNoticeLinkProps): React.ReactElement {
  const compact = variant === CopyrightNoticeVariant.COMPACT;

  return (
    <span className={cn('inline-flex max-w-full flex-wrap items-center gap-x-2', className)}>
      <a
        href={COPYRIGHT_URL}
        target="_blank"
        rel="noopener noreferrer"
        title={`${COPYRIGHT_NOTICE} ${rightsLabel}`}
        data-copyright-notice={variant}
        className={cn(
          'text-muted-foreground hover:text-foreground focus-visible:ring-primary/40 inline-block min-h-6 max-w-full min-w-0 rounded-sm py-1 leading-4 font-normal tracking-normal normal-case outline-none focus-visible:ring-2',
          compact ? 'touch:text-xs truncate-fixed text-[10px] max-[359px]:!text-[10px]' : 'text-xs',
        )}
      >
        {/* The holder's line reads left to right in every language. */}
        <bdi dir="ltr">{compact ? COPYRIGHT_NOTICE_COMPACT : COPYRIGHT_NOTICE}</bdi>
        {compact ? null : ` ${rightsLabel}`}
      </a>
      {/* Outside the link, so a narrow bar wraps it under the notice instead of cutting it. */}
      <bdi
        dir="ltr"
        title={versionTitle}
        data-testid="app-version"
        className={cn(
          'text-muted-foreground leading-4 font-normal tracking-normal whitespace-nowrap normal-case',
          compact ? 'touch:text-xs text-[10px] max-[359px]:!text-[10px]' : 'text-xs',
        )}
      >
        {`v${APP_VERSION}`}
      </bdi>
    </span>
  );
}
