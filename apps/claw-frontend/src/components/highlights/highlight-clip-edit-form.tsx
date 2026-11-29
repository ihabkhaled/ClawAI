import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  HIGHLIGHT_DESCRIPTION_LIMIT_BYTES,
  HIGHLIGHT_TAGS_LIMIT_CHARS,
  HIGHLIGHT_TITLE_LIMIT_CHARS,
} from '@/constants/highlight.constants';
import type { HighlightClipEditFormProps } from '@/types/highlight-component.types';
import { countCodePoints, countUtf8Bytes } from '@/utilities/highlight-clip.utility';
import { textFieldDirection } from '@/utilities/text-direction.utility';

/** Edit the suggested title, description and tags, with the server limits shown. */
export function HighlightClipEditForm({
  clip,
  edit,
  t,
}: HighlightClipEditFormProps): React.ReactElement {
  const titleId = `highlight-title-${clip.id}`;
  const descriptionId = `highlight-description-${clip.id}`;
  const tagsId = `highlight-tags-${clip.id}`;
  const hasErrors = Object.values(edit.errors).some((error) => error !== null);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        edit.save();
      }}
    >
      <p className="text-muted-foreground text-xs">{t('highlights.clips.editNote')}</p>
      <div className="space-y-1">
        <label htmlFor={titleId} className="text-sm font-medium">
          {t('highlights.clips.titleLabel')}
        </label>
        <Input
          id={titleId}
          name={titleId}
          lang={clip.language}
          dir={textFieldDirection(edit.copy.title)}
          value={edit.copy.title}
          error={edit.errors.title !== null}
          aria-describedby={`${titleId}-hint`}
          onChange={(event) => edit.change({ title: event.target.value })}
        />
        <p id={`${titleId}-hint`} className="text-muted-foreground text-xs">
          {edit.errors.title === null
            ? t('highlights.clips.counter', {
                count: countCodePoints(edit.copy.title),
                max: HIGHLIGHT_TITLE_LIMIT_CHARS,
              })
            : t(edit.errors.title)}
        </p>
      </div>
      <div className="space-y-1">
        <label htmlFor={descriptionId} className="text-sm font-medium">
          {t('highlights.clips.descriptionLabel')}
        </label>
        <Textarea
          id={descriptionId}
          name={descriptionId}
          lang={clip.language}
          dir={textFieldDirection(edit.copy.description)}
          rows={5}
          value={edit.copy.description}
          aria-invalid={edit.errors.description !== null}
          aria-describedby={`${descriptionId}-hint`}
          onChange={(event) => edit.change({ description: event.target.value })}
        />
        <p id={`${descriptionId}-hint`} className="text-muted-foreground text-xs">
          {edit.errors.description === null
            ? t('highlights.clips.counter', {
                count: countUtf8Bytes(edit.copy.description),
                max: HIGHLIGHT_DESCRIPTION_LIMIT_BYTES,
              })
            : t(edit.errors.description)}
        </p>
      </div>
      <div className="space-y-1">
        <label htmlFor={tagsId} className="text-sm font-medium">
          {t('highlights.clips.tagsLabel')}
        </label>
        <Input
          id={tagsId}
          name={tagsId}
          lang={clip.language}
          dir={textFieldDirection(edit.copy.tags)}
          value={edit.copy.tags}
          error={edit.errors.tags !== null}
          aria-describedby={`${tagsId}-hint`}
          onChange={(event) => edit.change({ tags: event.target.value })}
        />
        <p id={`${tagsId}-hint`} className="text-muted-foreground text-xs">
          {edit.errors.tags === null
            ? t('highlights.clips.counter', {
                count: countCodePoints(edit.copy.tags),
                max: HIGHLIGHT_TAGS_LIMIT_CHARS,
              })
            : t(edit.errors.tags)}
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={hasErrors || edit.isSaving} isLoading={edit.isSaving}>
          {t('common.save')}
        </Button>
        <Button variant="outline" onClick={edit.close}>
          {t('common.cancel')}
        </Button>
      </div>
    </form>
  );
}
