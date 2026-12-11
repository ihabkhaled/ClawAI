import { Brush, Download, ExternalLink } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/lib/i18n';
import type { ImageCompletedStateProps } from '@/types';

export function ImageCompletedState({
  blobUrl,
  prompt,
  onEditRegion,
}: ImageCompletedStateProps): React.ReactElement {
  const { t } = useTranslation();
  return (
    <div className="border-border rounded-xl border p-3">
      <img alt={prompt} className="max-h-[512px] w-full rounded-lg object-cover" src={blobUrl} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <a
          className="hover:bg-muted flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
          download="generated-image.png"
          href={blobUrl}
        >
          <Download className="h-3 w-3" />
          {t('common.download')}
        </a>
        <a
          className="hover:bg-muted flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs"
          href={blobUrl}
          rel="noreferrer"
          target="_blank"
        >
          <ExternalLink className="h-3 w-3" />
          {t('chat.open')}
        </a>
        {onEditRegion === undefined ? null : (
          <Button
            type="button"
            variant="outline"
            className="touch:min-h-11 h-auto gap-1.5 rounded-lg px-3 py-1.5 text-xs"
            onClick={onEditRegion}
            data-testid="image-edit-region"
          >
            <Brush className="h-3 w-3" aria-hidden="true" />
            {t('chat.maskEdit.editRegion')}
          </Button>
        )}
      </div>
    </div>
  );
}
