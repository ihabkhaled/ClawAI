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
import { Textarea } from '@/components/ui/textarea';
import { CONTEXT_PACK_SCOPE_LABEL_KEYS } from '@/constants/context-pack.constants';
import { ContextPackScope } from '@/enums';
import { useContextPackFormState } from '@/hooks/context-packs/use-context-pack-form-state';
import { useTranslation } from '@/lib/i18n';
import type { ContextPackFormProps } from '@/types';

export function ContextPackForm({ open, onOpenChange, onSubmit, isPending }: ContextPackFormProps) {
  const { t } = useTranslation();
  const {
    name,
    setName,
    description,
    setDescription,
    scope,
    setScope,
    fieldErrors,
    handleSubmit,
    handleOpenChange,
  } = useContextPackFormState({ open, onSubmit, onOpenChange });

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{t('context.createPack')}</DialogTitle>
          <DialogDescription>
            {t('context.createPackDesc')}
            interactions.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-4">
          <div className="grid grid-cols-1 gap-2">
            <label htmlFor="pack-name" className="text-sm font-medium">
              {t('context.name')}
            </label>
            <Input
              id="pack-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('context.namePlaceholder')}
            />
            {fieldErrors.name ? (
              <p className="text-destructive mt-1 text-sm">{fieldErrors.name[0]}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2">
            <label htmlFor="pack-description" className="text-sm font-medium">
              {t('context.descriptionOptional')}
            </label>
            <Textarea
              id="pack-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t('context.descriptionPlaceholder')}
              rows={3}
            />
            {fieldErrors.description ? (
              <p className="text-destructive mt-1 text-sm">{fieldErrors.description[0]}</p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-2">
            <label htmlFor="pack-scope" className="text-sm font-medium">
              {t('context.scopeOptional')}
            </label>
            <Select value={scope} onValueChange={(value) => setScope(value as ContextPackScope)}>
              <SelectTrigger id="pack-scope">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.values(ContextPackScope).map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(CONTEXT_PACK_SCOPE_LABEL_KEYS[value])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {fieldErrors.scope ? (
              <p className="text-destructive mt-1 text-sm">{fieldErrors.scope[0]}</p>
            ) : null}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? t('context.creating') : t('context.createPack')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
