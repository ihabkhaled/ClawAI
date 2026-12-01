import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';

import { PlatformModelPickerField } from '@/components/admin/platform-models/platform-model-picker-field';
import { Button } from '@/components/ui/button';
import { LiveModelChainDirection } from '@/enums/live-model-chain.enum';
import type { AdminLiveModelChainRowProps } from '@/types/live-admin.types';

/** One model of a chain: the chat model picker, move up/down, remove. */
export function AdminLiveModelChainRow({
  editor,
  index,
  count,
  row,
  groups,
  isLoading,
  t,
  actions,
}: AdminLiveModelChainRowProps): React.ReactElement {
  const position = { position: index + 1 };
  const id = `admin-live-${editor.kind}-${String(index)}`;
  return (
    <li className="flex min-w-0 flex-wrap items-start gap-2 sm:flex-nowrap" data-testid={id}>
      <span className="text-muted-foreground w-5 shrink-0 pt-2.5 text-xs tabular-nums">
        {index + 1}.
      </span>
      {/* On a phone the picker takes the row and the three buttons wrap under it. */}
      <div className="flex min-w-0 flex-1 basis-[calc(100%-2rem)] sm:basis-0">
        <PlatformModelPickerField
          id={id}
          groups={groups}
          row={row}
          isLoading={isLoading}
          ariaLabel={t('live.admin.modelPosition', position)}
          onChange={(next) => actions.setChainModel(editor.kind, index, next)}
          t={t}
        />
      </div>
      <div className="ms-auto flex shrink-0 gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          className="touch:min-h-11 touch:min-w-11"
          aria-label={t('live.admin.moveUp', position)}
          disabled={index === 0}
          onClick={() => actions.moveChainRow(editor.kind, index, LiveModelChainDirection.UP)}
        >
          <ArrowUp className="size-4" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="touch:min-h-11 touch:min-w-11"
          aria-label={t('live.admin.moveDown', position)}
          disabled={index === count - 1}
          onClick={() => actions.moveChainRow(editor.kind, index, LiveModelChainDirection.DOWN)}
        >
          <ArrowDown className="size-4" aria-hidden="true" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="touch:min-h-11 touch:min-w-11"
          aria-label={t('live.admin.removeModel', position)}
          disabled={count <= editor.min}
          onClick={() => actions.removeChainRow(editor.kind, index)}
        >
          <Trash2 className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </li>
  );
}
