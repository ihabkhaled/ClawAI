import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from 'lucide-react';
import type * as React from 'react';

import { ModelPicker } from '@/components/chat/model-picker';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { MAX_CHAIN_STEPS } from '@/constants';
import { useEscalationModelPicker } from '@/hooks/chat/use-escalation-model-picker';
import type { EscalationChainBuilderProps } from '@/types';

export function EscalationChainBuilder({
  chainModels,
  onAddModel,
  onRemoveModel,
  onMoveUp,
  onMoveDown,
  selectionError,
  t,
}: EscalationChainBuilderProps): React.ReactElement {
  const picker = useEscalationModelPicker({ chainModels, onAddModel });

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pt-4 pb-2">
          <CardTitle className="text-sm font-medium">{t('escalation.chainBuilder')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {chainModels.length === 0 ? (
            <p className="text-muted-foreground text-xs">{t('escalation.addModel')}</p>
          ) : null}

          {chainModels.map((step, index) => (
            <div
              key={`${step.provider}/${step.model}/${String(index)}`}
              className="bg-muted/30 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2"
            >
              <Badge variant="outline" className="shrink-0 text-xs">
                {index + 1}
              </Badge>
              <ChevronRight className="text-muted-foreground h-3 w-3 shrink-0" />
              {/* The floor makes the buttons wrap under the name on a phone instead of crushing it. */}
              <span className="min-w-[8rem] flex-1 text-sm break-all">
                {step.provider} / {step.model}
              </span>
              <div className="ms-auto flex shrink-0 items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={index === 0}
                  onClick={() => onMoveUp(index)}
                  title={t('escalation.moveUp')}
                  aria-label={t('escalation.moveUp')}
                >
                  <ArrowUp className="h-3 w-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  disabled={index === chainModels.length - 1}
                  onClick={() => onMoveDown(index)}
                  title={t('escalation.moveDown')}
                  aria-label={t('escalation.moveDown')}
                >
                  <ArrowDown className="h-3 w-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-destructive hover:text-destructive h-7 w-7"
                  onClick={() => onRemoveModel(index)}
                  title={t('escalation.removeModel')}
                  aria-label={t('escalation.removeModel')}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          ))}

          {selectionError ? <p className="text-destructive text-xs">{selectionError}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pt-4 pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-sm font-medium">{t('escalation.addModel')}</CardTitle>
            <span className="text-muted-foreground text-xs">
              {chainModels.length}/{MAX_CHAIN_STEPS}
            </span>
          </div>
        </CardHeader>
        <CardContent>
          <ModelPicker
            id="escalation-add-model"
            ariaLabel={t('escalation.addModel')}
            groups={picker.groups}
            value={null}
            onChange={picker.handleChange}
            isLoading={picker.isLoading}
            disabled={picker.isMaxReached}
            placeholder={
              picker.isMaxReached
                ? t('escalation.maxSteps', { max: MAX_CHAIN_STEPS })
                : t('escalation.addModel')
            }
            loadingPlaceholder={t('chat.modelSelector.loading')}
            emptyPlaceholder={t('chat.modelSelector.empty')}
            searchPlaceholder={t('chat.modelSelector.search')}
            noResultsLabel={t('chat.modelSelector.noResults')}
          />
        </CardContent>
      </Card>
    </div>
  );
}
