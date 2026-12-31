'use client';

import { Download, ExternalLink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { usePictureCard } from '@/hooks/chat/use-picture-card';
import type { PictureCardProps } from '@/types/answer-pictures.types';
import { fileActionName } from '@/utilities/file-card.utility';
import { resolveTextDirection } from '@/utilities/text-direction.utility';

/**
 * One picture: a small preview, a click enlarges it over the page, and it can be saved. The link to the page
 * it came from is always there, also when the copy has expired.
 */
export function PictureCard({ picture }: PictureCardProps): React.ReactElement {
  const { t, blobUrl, isUnavailable, pageUrl, site, filename, handleImageError } = usePictureCard({
    picture,
  });
  const { title, width, height } = picture;
  const direction = resolveTextDirection(title);
  const pageLink =
    pageUrl === null ? null : (
      <a
        href={pageUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={fileActionName(t('answerPictures.openPage'), `${title} ${site}`)}
        className="text-primary touch:min-h-11 inline-flex max-w-full items-center gap-1 text-xs hover:underline"
      >
        <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span dir="ltr" className="truncate">
          {site}
        </span>
      </a>
    );

  if (isUnavailable) {
    return (
      <div className="border-border bg-card flex flex-col gap-1 rounded-lg border p-2 text-xs">
        <p dir={direction} className="line-clamp-2 font-medium break-words">
          {title}
        </p>
        <p className="text-muted-foreground">{t('answerPictures.unavailable')}</p>
        {pageLink}
      </div>
    );
  }

  return (
    <div className="border-border bg-card flex flex-col overflow-hidden rounded-lg border">
      {blobUrl === null ? (
        <Skeleton className="aspect-[4/3] w-full rounded-none" />
      ) : (
        <Dialog>
          <DialogTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              className="aspect-[4/3] h-auto w-full rounded-none p-0"
              aria-label={fileActionName(t('answerPictures.enlarge'), title)}
            >
              <img
                src={blobUrl}
                alt=""
                width={width}
                height={height}
                className="h-full w-full object-cover"
                onError={handleImageError}
              />
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-4xl">
            <DialogHeader>
              <DialogTitle dir={direction} className="text-base break-words">
                {title}
              </DialogTitle>
              <DialogDescription>{t('answerPictures.rights')}</DialogDescription>
            </DialogHeader>
            <img
              src={blobUrl}
              alt={title}
              width={width}
              height={height}
              className="mx-auto h-auto max-h-[65dvh] w-auto max-w-full object-contain"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {pageLink}
              <Button asChild variant="outline" size="sm" className="touch:min-h-11 gap-1">
                <a href={blobUrl} download={filename}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {t('answerPictures.download')}
                </a>
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      <div className="flex min-w-0 flex-col gap-0.5 p-2">
        <p dir={direction} className="line-clamp-2 text-xs font-medium break-words">
          {title}
        </p>
        {pageLink}
      </div>
    </div>
  );
}
