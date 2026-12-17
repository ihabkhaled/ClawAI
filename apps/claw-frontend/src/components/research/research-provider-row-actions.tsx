'use client';

import { Copy, FlaskConical, RotateCcw } from 'lucide-react';

import { ResearchProviderTryPanel } from '@/components/research/research-provider-try-panel';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useResearchProviderRowActions } from '@/hooks/research/use-research-provider-row-actions';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderRowActionsProps } from '@/types/research-provider-template.types';

/**
 * The template-era buttons of one provider row: Test (one fixed search, the sentence and the first three
 * results), Duplicate (with the engine choice) and "clear out of credit". The badges live in the table columns.
 * Mounted next to the row's own buttons; it owns its dialogs.
 */
export function ResearchProviderRowActions({
  provider,
  canWrite,
  engines = [],
}: ResearchProviderRowActionsProps): React.ReactElement {
  const { t } = useTranslation();
  const ctrl = useResearchProviderRowActions(provider, engines);
  const outOfCredit = (provider.creditExhaustedAt ?? null) !== null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {canWrite ? (
        <>
          <Button
            variant="outline"
            size="sm"
            disabled={ctrl.isTrying}
            onClick={() => void ctrl.runTry()}
          >
            <FlaskConical className="me-1 size-4" />
            {t('research.providers.test')}
          </Button>
          <Button variant="outline" size="sm" onClick={ctrl.openDuplicate}>
            <Copy className="me-1 size-4" />
            {t('researchProviderTemplates.duplicate')}
          </Button>
          {outOfCredit ? (
            <Button
              variant="outline"
              size="sm"
              disabled={ctrl.isClearingCredit}
              onClick={() => void ctrl.clearCredit()}
            >
              <RotateCcw className="me-1 size-4" />
              {t('researchProviderTemplates.clearCredit')}
            </Button>
          ) : null}
        </>
      ) : null}
      {ctrl.tryResult !== null || ctrl.isTrying ? (
        <div className="basis-full">
          <ResearchProviderTryPanel
            result={ctrl.tryResult}
            isPending={ctrl.isTrying}
            sample={ctrl.sample}
            onSampleChange={ctrl.setSample}
            onTry={() => void ctrl.runTry()}
          />
        </div>
      ) : null}
      {ctrl.errorKey !== null ? (
        <p role="alert" className="text-destructive basis-full text-xs">
          {t(ctrl.errorKey)}
        </p>
      ) : null}
      <Dialog
        open={ctrl.isDuplicateOpen}
        onOpenChange={(next) => (next || ctrl.isDuplicating ? undefined : ctrl.closeDuplicate())}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {t('researchProviderTemplates.duplicateTitle', { name: provider.name })}
            </DialogTitle>
            <DialogDescription>{t('researchProviderTemplates.duplicateHint')}</DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void ctrl.submitDuplicate();
            }}
          >
            <label htmlFor={`rpd-name-${provider.id}`} className="text-sm font-medium">
              {t('researchProviderTemplates.duplicateName')}
            </label>
            <Input
              id={`rpd-name-${provider.id}`}
              value={ctrl.copyName}
              onChange={(event) => ctrl.setCopyName(event.target.value)}
            />
            {engines.length > 0 ? (
              <>
                <label htmlFor={`rpd-engine-${provider.id}`} className="text-sm font-medium">
                  {t('researchProviderTemplates.engine')}
                </label>
                <Select
                  value={ctrl.duplicateEngineId}
                  onValueChange={ctrl.setDuplicateEngineId}
                  disabled={ctrl.isDuplicating}
                >
                  <SelectTrigger id={`rpd-engine-${provider.id}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {engines.map((engine) => (
                      <SelectItem key={engine.id} value={engine.id}>
                        {engine.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            ) : null}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={ctrl.closeDuplicate}
                disabled={ctrl.isDuplicating}
              >
                {t('researchProviderTemplates.close')}
              </Button>
              <Button type="submit" disabled={ctrl.isDuplicating || ctrl.copyName.trim() === ''}>
                {ctrl.isDuplicating
                  ? t('researchProviderTemplates.saving')
                  : t('researchProviderTemplates.duplicate')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
