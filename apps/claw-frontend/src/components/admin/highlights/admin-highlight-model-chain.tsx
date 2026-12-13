import { HIGHLIGHT_PLATFORM_CHAIN_MAX_MODELS } from '@claw/shared-types';
import { Trash2 } from 'lucide-react';

import { PlatformModelPickerField } from '@/components/admin/platform-models/platform-model-picker-field';
import { ModelPicker } from '@/components/chat/model-picker';
import { Button } from '@/components/ui/button';
import {
  HIGHLIGHT_CHAIN_HINT_KEYS,
  HIGHLIGHT_CHAIN_OFFERED,
  HIGHLIGHT_OPTIONAL_CHAINS,
} from '@/constants/highlight-admin.constants';
import type { AdminHighlightChainProps } from '@/types/highlight-admin.types';
import {
  platformModelChainView,
  platformModelRefFromValue,
} from '@/utilities/platform-model-chain.utility';

/**
 * A chain of platform-paid models, walked in order. Every entry is CHOSEN from the chat model list
 * (rules/71): connector and model come from one choice and the request style from the connector.
 */
export function AdminHighlightModelChain({
  chain,
  titleKey,
  refs,
  catalog,
  onChange,
  t,
}: AdminHighlightChainProps): React.ReactElement {
  const offered = HIGHLIGHT_CHAIN_OFFERED[chain](catalog);
  const isOptional = HIGHLIGHT_OPTIONAL_CHAINS.has(chain);
  const view = platformModelChainView(offered, refs, catalog.isKnown, {
    group: t('platformModels.unavailableGroup'),
    tag: t('platformModels.unavailableTag'),
  });
  return (
    <fieldset
      className="flex min-w-0 flex-col gap-2"
      data-testid={`admin-highlight-chain-${chain}`}
    >
      <legend className="text-sm font-semibold">{t(titleKey)}</legend>
      <p className="text-muted-foreground text-xs">{t(HIGHLIGHT_CHAIN_HINT_KEYS[chain])}</p>
      {!catalog.isLoading && !catalog.isKnown ? (
        <p role="alert" className="text-destructive text-xs">
          {t('platformModels.catalogUnknown')}
        </p>
      ) : null}
      <ol className="flex flex-col gap-2">
        {view.rows.map((row, index) => (
          // The position is the identity: a chain is an ordered list the admin edits in place.
          <li key={`${chain}-${String(index)}-${row.value}`} className="flex min-w-0 gap-2">
            <span className="text-muted-foreground w-5 shrink-0 pt-2.5 text-xs tabular-nums">
              {index + 1}.
            </span>
            <PlatformModelPickerField
              id={`admin-highlight-${chain}-${String(index)}`}
              groups={view.groups}
              row={row}
              isLoading={catalog.isLoading}
              ariaLabel={t('platformModels.position', { position: index + 1 })}
              onChange={(value) => {
                const picked = platformModelRefFromValue(value);
                if (picked !== null) {
                  onChange(
                    chain,
                    refs.map((ref, position) => (position === index ? picked : ref)),
                  );
                }
              }}
              t={t}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              className="touch:min-h-11 touch:min-w-11 shrink-0"
              aria-label={t('highlights.admin.chainRemove')}
              disabled={refs.length <= (isOptional ? 0 : 1)}
              onClick={() =>
                onChange(
                  chain,
                  refs.filter((_, position) => position !== index),
                )
              }
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          </li>
        ))}
      </ol>
      {refs.length >= HIGHLIGHT_PLATFORM_CHAIN_MAX_MODELS ? null : (
        <div className="w-full sm:max-w-sm">
          <ModelPicker
            id={`admin-highlight-${chain}-add`}
            groups={offered}
            value={null}
            onChange={(value) => {
              const picked = platformModelRefFromValue(value);
              if (picked !== null) {
                onChange(chain, [...refs, picked]);
              }
            }}
            isLoading={catalog.isLoading}
            ariaLabel={t('highlights.admin.chainAdd')}
            placeholder={t('highlights.admin.chainAdd')}
            loadingPlaceholder={t('chat.modelSelector.loading')}
            emptyPlaceholder={t('chat.modelSelector.empty')}
            searchPlaceholder={t('chat.modelSelector.search')}
            noResultsLabel={t('chat.modelSelector.noResults')}
            triggerClassName="touch:min-h-11"
          />
        </div>
      )}
    </fieldset>
  );
}
