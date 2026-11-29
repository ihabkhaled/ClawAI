import { HighlightModelApiStyle } from '@claw/shared-types';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { AdminHighlightChainProps } from '@/types/highlight-admin.types';

/** A chain of platform-paid models, walked in order. */
export function AdminHighlightModelChain({
  chain,
  titleKey,
  refs,
  onChange,
  t,
}: AdminHighlightChainProps): React.ReactElement {
  const replace = (index: number, change: Partial<(typeof refs)[number]>): void =>
    onChange(
      chain,
      refs.map((ref, position) => (position === index ? { ...ref, ...change } : ref)),
    );
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-semibold">{t(titleKey)}</legend>
      {refs.map((ref, index) => (
        // The position is the identity: a chain is an ordered list the admin edits in place.
        <div
          key={`${chain}-${String(index)}`}
          className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_2fr_1fr_auto]"
        >
          <Input
            name={`${chain}-connector-${String(index)}`}
            dir="ltr"
            aria-label={t('highlights.admin.chainConnector')}
            value={ref.connector}
            onChange={(event) => replace(index, { connector: event.target.value })}
          />
          <Input
            name={`${chain}-model-${String(index)}`}
            dir="ltr"
            aria-label={t('highlights.admin.chainModel')}
            value={ref.model}
            onChange={(event) => replace(index, { model: event.target.value })}
          />
          <Select
            name={`${chain}-style-${String(index)}`}
            value={ref.style}
            onValueChange={(value) =>
              replace(index, {
                style:
                  Object.values(HighlightModelApiStyle).find((style) => style === value) ??
                  ref.style,
              })
            }
          >
            <SelectTrigger aria-label={t('highlights.admin.chainStyle')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.values(HighlightModelApiStyle).map((style) => (
                <SelectItem key={style} value={style}>
                  {style}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="ghost"
            size="sm"
            className="touch:min-h-11"
            aria-label={t('highlights.admin.chainRemove')}
            onClick={() =>
              onChange(
                chain,
                refs.filter((_, position) => position !== index),
              )
            }
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() =>
          onChange(chain, [
            ...refs,
            { connector: '', model: '', style: HighlightModelApiStyle.OPENAI_COMPAT },
          ])
        }
      >
        {t('highlights.admin.chainAdd')}
      </Button>
    </fieldset>
  );
}
