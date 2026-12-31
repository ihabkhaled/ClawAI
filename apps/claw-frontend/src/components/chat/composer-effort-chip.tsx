'use client';

import { Gauge } from 'lucide-react';

import { ComposerEffortPanel } from '@/components/chat/composer-effort-panel';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { COMPOSER_PLUS_POPOVER_WIDTH_CLASS } from '@/constants/composer-plus-menu.constants';
import { useComposerEffortChip } from '@/hooks/chat/use-composer-effort-chip';
import { cn } from '@/lib/utils';
import type { ComposerEffortPanelProps } from '@/types/composer-effort.types';

/**
 * The picked effort, on the composer itself: a raised level costs more on every send, so it is not left inside the
 * "+" menu. Absent until the user picks above Instant.
 */
export function ComposerEffortChip({
  effortModel,
}: ComposerEffortPanelProps): React.ReactElement | null {
  const chip = useComposerEffortChip(effortModel);
  if (chip === null) {
    return null;
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={chip.label}
          title={chip.label}
          className="touch:h-11 h-9 max-w-[9rem] shrink-0 gap-1.5 rounded-full px-2.5 text-xs"
        >
          <Gauge className="text-primary size-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">{chip.level}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="start"
        className={cn(
          COMPOSER_PLUS_POPOVER_WIDTH_CLASS,
          'max-h-[min(70dvh,var(--radix-popover-content-available-height))] overflow-y-auto p-1',
        )}
      >
        <ComposerEffortPanel effortModel={effortModel} />
      </PopoverContent>
    </Popover>
  );
}
