'use client';

import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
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
import { HIGHLIGHT_RECUT_ASPECTS, HIGHLIGHT_RECUT_FRAMINGS } from '@/constants/highlight.constants';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import type { HighlightClipRecutDialogProps } from '@/types/highlight-component.types';
import { highlightEnumKey } from '@/utilities/highlight-format.utility';

/** New start and end, shape, framing and captions for one clip. It costs nothing (ADR-280). */
export function HighlightClipRecutDialog({
  clipId,
  draft,
  recut,
  t,
}: HighlightClipRecutDialogProps): React.ReactElement {
  const startId = `highlight-recut-start-${clipId}`;
  const endId = `highlight-recut-end-${clipId}`;
  const aspectId = `highlight-recut-aspect-${clipId}`;
  const framingId = `highlight-recut-framing-${clipId}`;
  const captionsId = `highlight-recut-captions-${clipId}`;
  const hintId = `highlight-recut-hint-${clipId}`;
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : recut.close())}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('highlights.recut.title')}</DialogTitle>
          <DialogDescription>{t('highlights.recut.description')}</DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            recut.submit();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={startId} className="text-sm font-medium">
                {t('highlights.recut.start')}
              </label>
              <Input
                id={startId}
                name={startId}
                dir="ltr"
                inputMode="decimal"
                value={draft.start}
                error={recut.problem !== null}
                aria-describedby={hintId}
                onChange={(event) => recut.change({ start: event.target.value })}
              />
            </div>
            <div className="space-y-1">
              <label htmlFor={endId} className="text-sm font-medium">
                {t('highlights.recut.end')}
              </label>
              <Input
                id={endId}
                name={endId}
                dir="ltr"
                inputMode="decimal"
                value={draft.end}
                error={recut.problem !== null}
                aria-describedby={hintId}
                onChange={(event) => recut.change({ end: event.target.value })}
              />
            </div>
          </div>
          <p
            id={hintId}
            role={recut.problem === null ? undefined : 'alert'}
            className={
              recut.problem === null ? 'text-muted-foreground text-xs' : 'text-destructive text-xs'
            }
          >
            {recut.problem === null
              ? t('highlights.recut.timeHint')
              : t(recut.problem.key, recut.problem.params)}
          </p>
          <div className="space-y-1">
            <label htmlFor={aspectId} className="text-sm font-medium">
              {t('highlights.recut.shape')}
            </label>
            <Select
              name={aspectId}
              value={draft.aspect}
              onValueChange={(value) => {
                const aspect = HIGHLIGHT_RECUT_ASPECTS.find((item) => item === value);
                if (aspect !== undefined) {
                  recut.change({ aspect });
                }
              }}
            >
              <SelectTrigger id={aspectId}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HIGHLIGHT_RECUT_ASPECTS.map((aspect) => (
                  <SelectItem key={aspect} value={aspect}>
                    {t(highlightEnumKey(HighlightEnumSection.ASPECTS, aspect))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <label htmlFor={framingId} className="text-sm font-medium">
              {t('highlights.recut.framing')}
            </label>
            <Select
              name={framingId}
              value={draft.framing}
              onValueChange={(value) => {
                const framing = HIGHLIGHT_RECUT_FRAMINGS.find((item) => item === value);
                if (framing !== undefined) {
                  recut.change({ framing });
                }
              }}
            >
              <SelectTrigger id={framingId}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {HIGHLIGHT_RECUT_FRAMINGS.map((framing) => (
                  <SelectItem key={framing} value={framing}>
                    {t(highlightEnumKey(HighlightEnumSection.FRAMINGS, framing))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-start gap-2">
            <Checkbox
              id={captionsId}
              name={captionsId}
              checked={draft.captions}
              onCheckedChange={(checked) => recut.change({ captions: checked === true })}
            />
            <div className="space-y-1">
              <label htmlFor={captionsId} className="text-sm font-medium">
                {t('highlights.recut.captions')}
              </label>
              <p className="text-muted-foreground text-xs">{t('highlights.recut.captionsHint')}</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={recut.close}>
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              disabled={recut.problem !== null || recut.isSubmitting}
              isLoading={recut.isSubmitting}
            >
              {t('highlights.recut.submit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
