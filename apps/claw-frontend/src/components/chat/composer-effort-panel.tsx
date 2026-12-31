'use client';

import { Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { COMPOSER_EFFORT_OPTIONS } from '@/constants/composer-effort.constants';
import {
  COMPOSER_PLUS_ITEM_ATTRIBUTE,
  COMPOSER_PLUS_OPTION_CLASS,
} from '@/constants/composer-plus-menu.constants';
import { useEffortOptions } from '@/hooks/chat/use-effort-options';
import { useTranslation } from '@/lib/i18n';
import { useComposerEffortStore } from '@/stores/composer-effort.store';
import type { ComposerEffortPanelProps } from '@/types/composer-effort.types';
import { shownEffortOf } from '@/utilities/composer-effort.utility';

/** The effort levels as one radio list; a level the picked model lacks cannot be chosen. */
export function ComposerEffortPanel({ effortModel }: ComposerEffortPanelProps): React.ReactElement {
  const { t } = useTranslation();
  const effort = useComposerEffortStore((state) => state.effort);
  const setEffort = useComposerEffortStore((state) => state.setEffort);
  const options = useEffortOptions(effortModel);
  const shown = shownEffortOf(effort, options);

  return (
    <div
      role="radiogroup"
      aria-label={t('chat.composerMenu.effortLabel')}
      className="flex flex-col gap-0.5 p-1"
    >
      {COMPOSER_EFFORT_OPTIONS.map((option) => {
        const selected = shown === option.value;
        const unavailable = options !== undefined && !options.levels.includes(option.value);
        return (
          <Button
            key={option.value}
            type="button"
            variant="ghost"
            role="radio"
            aria-checked={selected}
            disabled={unavailable}
            onClick={() => setEffort(option.value)}
            className={COMPOSER_PLUS_OPTION_CLASS}
            {...{ [COMPOSER_PLUS_ITEM_ATTRIBUTE]: '' }}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-sm leading-tight font-medium">{t(option.labelKey)}</span>
              <span className="text-muted-foreground text-xs leading-snug">
                {t(unavailable ? 'chat.composerMenu.effortUnavailableHint' : option.hintKey)}
              </span>
            </span>
            {selected ? (
              <Check className="text-primary size-4 shrink-0" aria-hidden="true" />
            ) : null}
          </Button>
        );
      })}
    </div>
  );
}
