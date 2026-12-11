'use client';

import { ChevronDown, Layers } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CONTEXT_SAVE_PACK_BUTTONS_MAX } from '@/constants/context-save.constants';
import { useTranslation } from '@/lib/i18n';
import type { ContextSavePackOptionsProps } from '@/types';

/**
 * The existing packs on the "which pack?" card: a button each while they are
 * few, one menu once they are not (the server offers up to 20). A menu rather
 * than a select because picking saves at once, and a closed select changes its
 * value on type-ahead.
 */
export function ContextSavePackOptions({
  options,
  disabled,
  onChoose,
}: ContextSavePackOptionsProps): React.ReactElement {
  const { t } = useTranslation();

  if (options.length <= CONTEXT_SAVE_PACK_BUTTONS_MAX) {
    return (
      <>
        {options.map((option) => (
          <Button
            key={option.id}
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => onChoose(option.id)}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            {option.name}
          </Button>
        ))}
      </>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="sm" variant="outline" disabled={disabled}>
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          {t('chat.contextSave.proposal.packPick')}
          <ChevronDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(20rem,var(--radix-dropdown-menu-content-available-height))] w-72"
      >
        {options.map((option) => (
          <DropdownMenuItem key={option.id} onSelect={() => onChoose(option.id)}>
            <span className="min-w-0 break-words">{option.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
