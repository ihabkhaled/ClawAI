import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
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
import { Switch } from '@/components/ui/switch';
import {
  RESEARCH_CATALOG_LABELS,
  RESEARCH_CATALOG_TYPES,
} from '@/constants/research-catalog.constants';
import { useResearchCatalogText } from '@/hooks/research/use-research-catalog-text';
import type { ResearchCatalogFormDialogProps } from '@/types/research-catalog.types';
import { researchCatalogFormErrorText } from '@/utilities/research-catalog.utility';

/** Add a site, or edit one (the domain stays fixed). A label other than "no label" needs its source. */
export function ResearchCatalogFormDialog({
  controller,
}: ResearchCatalogFormDialogProps): React.ReactElement {
  const { text, fill } = useResearchCatalogText();
  const { values, editing, setField } = controller;
  const errorText =
    controller.errorKey === null ? null : researchCatalogFormErrorText(text, controller.errorKey);
  return (
    <Dialog open={controller.isOpen} onOpenChange={(open) => (open ? null : controller.close())}>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
        data-testid="research-catalog-form"
      >
        <DialogHeader>
          <DialogTitle>
            {editing === null
              ? text.form.addTitle
              : fill(text.form.editTitle, { domain: editing.domain })}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 text-sm">
          <label className="flex flex-col gap-1">
            {text.form.domain}
            <Input
              dir="ltr"
              value={values.domain}
              disabled={editing !== null}
              maxLength={253}
              onChange={(event) => setField('domain', event.target.value)}
              data-testid="research-catalog-form-domain"
            />
          </label>
          <label className="flex flex-col gap-1">
            {text.form.name}
            <Input
              value={values.name}
              maxLength={120}
              onChange={(event) => setField('name', event.target.value)}
            />
          </label>
          <div className="flex flex-col gap-1">
            {text.form.type}
            <Select
              value={values.sourceType}
              onValueChange={(value) => setField('sourceType', value as typeof values.sourceType)}
            >
              <SelectTrigger aria-label={text.form.type}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RESEARCH_CATALOG_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {text.types[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex flex-col gap-1">
            {text.form.countries}
            <Input
              dir="ltr"
              value={values.countries}
              onChange={(event) => setField('countries', event.target.value)}
            />
            <span className="text-muted-foreground text-xs">{text.form.countriesHint}</span>
          </label>
          <label className="flex flex-col gap-1">
            {text.form.languages}
            <Input
              dir="ltr"
              value={values.languages}
              onChange={(event) => setField('languages', event.target.value)}
            />
            <span className="text-muted-foreground text-xs">{text.form.languagesHint}</span>
          </label>
          <div className="flex flex-col gap-1">
            {text.form.label}
            <Select
              value={values.ownershipLabel}
              onValueChange={(value) =>
                setField('ownershipLabel', value as typeof values.ownershipLabel)
              }
            >
              <SelectTrigger aria-label={text.form.label} data-testid="research-catalog-form-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RESEARCH_CATALOG_LABELS.map((label) => (
                  <SelectItem key={label} value={label}>
                    {text.labels[label]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <label className="flex flex-col gap-1">
            {text.form.labelSource}
            <Input
              value={values.ownershipSource}
              maxLength={500}
              onChange={(event) => setField('ownershipSource', event.target.value)}
              data-testid="research-catalog-form-label-source"
            />
            <span className="text-muted-foreground text-xs">{text.form.labelSourceHint}</span>
          </label>
          <label className="flex flex-col gap-1">
            {text.form.feed}
            <Input
              dir="ltr"
              value={values.feedUrl}
              maxLength={2000}
              onChange={(event) => setField('feedUrl', event.target.value)}
            />
          </label>
          <label className="flex items-center gap-2">
            <Switch
              checked={values.enabled}
              onCheckedChange={(checked) => setField('enabled', checked)}
            />
            {text.form.enabled}
          </label>
          {errorText === null ? null : (
            <p
              role="alert"
              data-testid="research-catalog-form-error"
              className="border-destructive/40 bg-destructive/10 text-destructive rounded border p-2 text-xs"
            >
              {errorText}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={controller.close} disabled={controller.isSaving}>
            {text.form.cancel}
          </Button>
          <Button
            onClick={() => void controller.submit()}
            disabled={controller.isSaving}
            data-testid="research-catalog-form-submit"
          >
            {text.form.save}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
