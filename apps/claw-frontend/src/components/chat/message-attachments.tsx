import { MessageAttachmentItem } from '@/components/chat/message-attachment-item';
import type { MessageAttachmentsProps } from '@/types/archive.types';

export function MessageAttachments({
  fileIds,
  isDelivered = false,
}: MessageAttachmentsProps): React.ReactElement | null {
  if (fileIds.length === 0) {
    return null;
  }

  return (
    <div className="mt-2 flex min-w-0 flex-wrap gap-2">
      {fileIds.map((fileId) => (
        <MessageAttachmentItem key={fileId} fileId={fileId} isDelivered={isDelivered} />
      ))}
    </div>
  );
}
