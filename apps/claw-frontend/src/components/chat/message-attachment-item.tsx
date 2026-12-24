import { UNLABELLED_UPLOAD_MIME_TYPE } from '@/constants/upload-mime.constants';
import { AttachmentPreviewKind } from '@/enums/attachment-preview-kind.enum';
import { useMessageAttachmentItem } from '@/hooks/chat/use-message-attachment-item';
import { useAttachmentFileMeta } from '@/hooks/files/use-attachment-file-meta';
import type { MessageAttachmentItemProps } from '@/types/archive.types';
import { getAttachmentPreviewKind } from '@/utilities/attachment-preview.utility';
import { isThumbnailableImage } from '@/utilities/file-library.utility';

import { ArchiveAttachmentCard } from './archive-attachment-card';
import { AttachmentFilePreview } from './attachment-file-preview';
import { AttachmentMediaPreview } from './attachment-media-preview';
import { AttachmentPlaceholder } from './attachment-placeholder';
import { AttachmentThumbnail } from './attachment-thumbnail';
import { DeliveredFileFrame } from './delivered-file-frame';

// Asks once (cached) whether the attachment is an archive before drawing it:
// the thumbnail downloads the file's bytes, which for a 50 MB file is exactly
// the wrong thing to do just to draw a tile, so only a small image is fetched. Non-archives used to
// ALL render through AttachmentThumbnail (an <img> tag) regardless of real
// type — a voice note, a video note, a PDF and a docx all rendered the
// browser's broken-image glyph, because their bytes are not decodable as an
// image. Metadata (mimeType) decides the real kind before anything renders.
export function MessageAttachmentItem({
  fileId,
  isDelivered = false,
}: MessageAttachmentItemProps): React.ReactElement {
  const ctrl = useMessageAttachmentItem(fileId);
  const meta = useAttachmentFileMeta(fileId);

  if (ctrl.isResolving || meta.isLoading) {
    return <AttachmentPlaceholder />;
  }
  if (ctrl.listing !== undefined) {
    return (
      <DeliveredFileFrame
        fileId={fileId}
        filename={ctrl.listing.filename}
        isDelivered={isDelivered}
      >
        <ArchiveAttachmentCard
          listing={ctrl.listing}
          // An archive the chat locked on request is finished work, not a refused upload.
          rejection={isDelivered ? null : ctrl.rejection}
          isExpanded={ctrl.isExpanded}
          onToggle={ctrl.toggleExpanded}
          passwordPrompt={ctrl.passwordPrompt}
          t={ctrl.t}
        />
      </DeliveredFileFrame>
    );
  }
  if (meta.file === undefined) {
    // No metadata (404, transient error): a plain file card. Its size is unknown, so nothing
    // downloads until the user asks.
    return (
      <AttachmentFilePreview
        fileId={fileId}
        filename={ctrl.t('chat.attachedFile')}
        mimeType={UNLABELLED_UPLOAD_MIME_TYPE}
        kind={AttachmentPreviewKind.Generic}
      />
    );
  }

  const kind = getAttachmentPreviewKind(meta.file.mimeType, meta.file.filename);
  if (kind === AttachmentPreviewKind.Image) {
    return isThumbnailableImage(meta.file) ? (
      <DeliveredFileFrame
        fileId={fileId}
        filename={meta.file.filename}
        isDelivered={isDelivered}
        showsName
      >
        <AttachmentThumbnail fileId={fileId} filename={meta.file.filename} />
      </DeliveredFileFrame>
    ) : (
      <AttachmentFilePreview
        fileId={fileId}
        filename={meta.file.filename}
        mimeType={meta.file.mimeType}
        kind={AttachmentPreviewKind.Generic}
      />
    );
  }
  if (kind === AttachmentPreviewKind.Audio || kind === AttachmentPreviewKind.Video) {
    return (
      <DeliveredFileFrame
        fileId={fileId}
        filename={meta.file.filename}
        isDelivered={isDelivered}
        showsName
      >
        <AttachmentMediaPreview
          fileId={fileId}
          filename={meta.file.filename}
          mimeType={meta.file.mimeType}
          kind={kind}
          media={meta.file.extractionMetadata?.media}
          isDelivered={isDelivered}
        />
      </DeliveredFileFrame>
    );
  }
  return (
    <AttachmentFilePreview
      fileId={fileId}
      filename={meta.file.filename}
      mimeType={meta.file.mimeType}
      kind={kind}
    />
  );
}
