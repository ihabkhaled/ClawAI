import { Plus } from 'lucide-react';

import { AdminLiveModelChainRow } from '@/components/admin/live/admin-live-model-chain-row';
import { Button } from '@/components/ui/button';
import { LiveModelChainKind } from '@/enums/live-model-chain.enum';
import type { AdminLiveModelChainProps } from '@/types/live-admin.types';
import { platformModelChainView } from '@/utilities/platform-model-chain.utility';

/** One ordered model list of the policy (first model, then fallbacks or extra agents). */
export function AdminLiveModelChain({
  editor,
  chain,
  catalog,
  invalid,
  t,
  actions,
}: AdminLiveModelChainProps): React.ReactElement {
  const titleId = `admin-live-${editor.kind}-title`;
  const view = platformModelChainView(
    editor.kind === LiveModelChainKind.VISION ? catalog.vision : catalog.text,
    chain,
    catalog.isKnown,
    { group: t('platformModels.unavailableGroup'), tag: t('platformModels.unavailableTag') },
  );
  return (
    <fieldset
      aria-labelledby={titleId}
      className="border-border flex min-w-0 flex-col gap-2 rounded-lg border p-3"
      data-testid={`admin-live-${editor.kind}`}
    >
      <legend id={titleId} className="text-foreground px-1 text-sm font-semibold">
        {t(editor.titleKey, { max: editor.max })}
      </legend>
      <p className="text-muted-foreground text-xs">{t(editor.hintKey)}</p>
      {!catalog.isLoading && !catalog.isKnown ? (
        <p role="alert" className="text-destructive text-xs">
          {t('platformModels.catalogUnknown')}
        </p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {view.rows.map((row, index) => (
          <AdminLiveModelChainRow
            key={`${String(index)}-${row.value}`}
            editor={editor}
            index={index}
            count={chain.length}
            row={row}
            groups={view.groups}
            isLoading={catalog.isLoading}
            t={t}
            actions={actions}
          />
        ))}
      </ol>
      {invalid ? (
        <p role="alert" className="text-destructive text-xs">
          {t('live.admin.chainLimit', { min: editor.min, max: editor.max })}
        </p>
      ) : null}
      <Button
        variant="outline"
        size="sm"
        className="touch:min-h-11 self-start"
        disabled={chain.length >= editor.max}
        onClick={() => actions.addChainRow(editor.kind)}
        data-testid={`admin-live-${editor.kind}-add`}
      >
        <Plus className="size-4" aria-hidden="true" />
        {t(editor.addKey)}
      </Button>
    </fieldset>
  );
}
