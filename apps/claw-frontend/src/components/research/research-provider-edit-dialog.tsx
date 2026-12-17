'use client';

import { ResearchProviderAdvancedFields } from '@/components/research/research-provider-advanced-fields';
import { ResearchProviderConnectionFields } from '@/components/research/research-provider-connection-fields';
import { ResearchProviderLimitsFields } from '@/components/research/research-provider-limits-fields';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTranslation } from '@/lib/i18n';
import type { ResearchProviderEditDialogProps } from '@/types/research-provider-edit.types';
import { researchProviderKindName } from '@/utilities/research-provider-admin.utility';

export function ResearchProviderEditDialog({
  open,
  onOpenChange,
  provider,
  form,
  onSetField,
  onSubmit,
  isSaving,
  errorKey,
  isGone,
  engines,
}: ResearchProviderEditDialogProps): React.ReactElement {
  const { t } = useTranslation();
  const locked = isSaving || isGone;
  return (
    <Dialog open={open} onOpenChange={(next) => (isSaving ? undefined : onOpenChange(next))}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('researchProviderEdit.title')}</DialogTitle>
          <DialogDescription>
            {provider !== null ? (
              <Badge variant="outline">{researchProviderKindName(provider.kind, t)}</Badge>
            ) : null}{' '}
            {t('researchProviderEdit.description')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit();
          }}
        >
          <ResearchProviderConnectionFields
            form={form}
            onSetField={onSetField}
            t={t}
            hasStoredKey={provider?.hasSecret === true}
            disabled={locked}
          />
          <ResearchProviderLimitsFields
            form={form}
            onSetField={onSetField}
            t={t}
            hasStoredKey={provider?.hasSecret === true}
            disabled={locked}
          />
          <ResearchProviderAdvancedFields
            form={form}
            onSetField={onSetField}
            t={t}
            hasStoredKey={provider?.hasSecret === true}
            disabled={locked}
            engines={engines}
          />
          {errorKey !== null ? (
            <p
              role="alert"
              className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-2 text-xs"
            >
              {t(errorKey)}
            </p>
          ) : null}
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={isSaving}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={locked}>
              {isSaving ? t('researchProviderEdit.saving') : t('researchProviderEdit.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
