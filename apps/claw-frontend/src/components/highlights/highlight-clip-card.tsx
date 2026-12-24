'use client';

import { HighlightClipStatus } from '@claw/shared-types';
import { Download, Pencil, Play, Scissors, Send, Square, Trash2, Upload } from 'lucide-react';

import { ConfirmDialog } from '@/components/common/confirm-dialog';
import { HighlightClipEditForm } from '@/components/highlights/highlight-clip-edit-form';
import { HighlightClipPlayer } from '@/components/highlights/highlight-clip-player';
import { HighlightClipRecutDialog } from '@/components/highlights/highlight-clip-recut-dialog';
import { HighlightClipRecutStatus } from '@/components/highlights/highlight-clip-recut-status';
import { HighlightClipWhy } from '@/components/highlights/highlight-clip-why';
import { HighlightCopyField } from '@/components/highlights/highlight-copy-field';
import { HighlightPublicationRow } from '@/components/highlights/highlight-publication-row';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HighlightEnumSection } from '@/enums/highlight.enum';
import { useHighlightClipCard } from '@/hooks/highlights/use-highlight-clip-card';
import type { HighlightClipCardProps } from '@/types/highlight-component.types';
import { readyHighlightRenditions } from '@/utilities/highlight-clip.utility';
import { formatHighlightTime, highlightEnumKey } from '@/utilities/highlight-format.utility';
import { isHighlightClipRecutting } from '@/utilities/highlight-recut.utility';

/**
 * One clip: poster or player, downloads, and the suggested title, description and comma-separated
 * tags, each with a copy button. Uploading is optional and offered only where it applies.
 */
export function HighlightClipCard({
  clip,
  canUpload,
  allowNewWork,
  isPlaying,
  onPlay,
  onUpload,
  onPostTiktok,
}: HighlightClipCardProps): React.ReactElement {
  const card = useHighlightClipCard(clip);
  const { t, edit, recut } = card;
  const renditions = readyHighlightRenditions(clip);
  const hasFiles = renditions.length > 0;
  return (
    <li
      ref={card.posterRef}
      className="border-border bg-card flex min-w-0 flex-col gap-3 rounded-lg border p-3"
      data-testid="highlight-clip-card"
    >
      {isPlaying ? (
        <HighlightClipPlayer clip={clip} />
      ) : (
        <div className="bg-muted flex aspect-video items-center justify-center overflow-hidden rounded-md">
          {card.posterUrl === null ? null : (
            <img
              src={card.posterUrl}
              alt={t('highlights.clips.posterAlt', { rank: clip.rank })}
              loading="lazy"
              className="h-full w-full object-contain"
            />
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Badge>{t('highlights.clips.rank', { rank: clip.rank })}</Badge>
        <Badge variant="outline">
          {t(highlightEnumKey(HighlightEnumSection.CATEGORIES, clip.category))}
        </Badge>
        {clip.status === HighlightClipStatus.READY ? null : (
          <Badge variant="warning">
            {t(highlightEnumKey(HighlightEnumSection.CLIP_STATUS, clip.status))}
          </Badge>
        )}
        {clip.score === null ? null : (
          <span>{t('highlights.clips.score', { score: clip.score })}</span>
        )}
        <span className="text-muted-foreground">
          {t('highlights.clips.sourceRange', {
            start: formatHighlightTime(clip.startMs),
            end: formatHighlightTime(clip.endMs),
          })}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {hasFiles ? (
          <Button
            variant="secondary"
            size="sm"
            className="touch:min-h-11 gap-1"
            onClick={() => onPlay(isPlaying ? null : clip.id)}
          >
            {isPlaying ? (
              <Square className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Play className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {t(isPlaying ? 'highlights.clips.stop' : 'highlights.clips.play')}
          </Button>
        ) : null}
        {renditions.map((rendition) => (
          <Button
            key={rendition.id}
            size="sm"
            className="touch:min-h-11 gap-1"
            isLoading={card.downloadingAspect === rendition.aspect}
            onClick={() => card.download(rendition.aspect)}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t('highlights.clips.download', {
              shape: t(highlightEnumKey(HighlightEnumSection.ASPECTS, rendition.aspect)),
            })}
          </Button>
        ))}
        {allowNewWork && clip.editableUntil ? (
          <Button
            variant="outline"
            size="sm"
            className="touch:min-h-11 gap-1"
            disabled={isHighlightClipRecutting(clip)}
            onClick={recut.open}
          >
            <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
            {t('highlights.recut.open')}
          </Button>
        ) : null}
        {canUpload && hasFiles ? (
          <Button
            variant="outline"
            size="sm"
            className="touch:min-h-11 gap-1"
            onClick={() => onUpload(clip.id)}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {t('highlights.publication.upload')}
          </Button>
        ) : null}
        {onPostTiktok !== undefined && hasFiles ? (
          <Button
            variant="outline"
            size="sm"
            className="touch:min-h-11 gap-1"
            onClick={() => onPostTiktok(clip.id)}
          >
            <Send className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden="true" />
            {t('highlights.tiktok.postClip')}
          </Button>
        ) : null}
      </div>
      <HighlightClipRecutStatus clip={clip} t={t} />
      {recut.draft === null ? null : (
        <HighlightClipRecutDialog clipId={clip.id} draft={recut.draft} recut={recut} t={t} />
      )}
      {edit.isEditing ? (
        <HighlightClipEditForm clip={clip} edit={edit} t={t} />
      ) : (
        <>
          <HighlightCopyField
            label={t('highlights.clips.titleLabel')}
            copyLabel={t('highlights.clips.copyTitle')}
            value={clip.title}
            language={clip.language}
            t={t}
          />
          <HighlightCopyField
            label={t('highlights.clips.descriptionLabel')}
            copyLabel={t('highlights.clips.copyDescription')}
            value={clip.description}
            language={clip.language}
            t={t}
          />
          <HighlightCopyField
            label={t('highlights.clips.tagsLabel')}
            copyLabel={t('highlights.clips.copyTags')}
            value={clip.tags}
            language={clip.language}
            t={t}
          />
        </>
      )}
      <HighlightClipWhy clip={clip} t={t} />
      {clip.publications.length === 0 ? null : (
        <ul className="flex flex-col gap-2">
          {clip.publications.map((publication) => (
            <HighlightPublicationRow
              key={publication.id}
              publication={publication}
              allowNewWork={allowNewWork}
            />
          ))}
        </ul>
      )}
      <div className="mt-auto flex gap-2">
        {edit.isEditing ? null : (
          <Button variant="ghost" size="sm" className="gap-1" onClick={edit.open}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            {t('common.edit')}
          </Button>
        )}
        <Button variant="ghost" size="sm" className="gap-1" onClick={card.askDelete}>
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          {t('common.delete')}
        </Button>
      </div>
      <ConfirmDialog
        open={card.confirmingDelete}
        onOpenChange={(open) => (open ? undefined : card.dismissDelete())}
        title={t('highlights.clips.deleteTitle')}
        description={t('highlights.clips.deleteDescription')}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        onConfirm={card.confirmDelete}
        isConfirming={card.isDeleting}
      />
    </li>
  );
}
