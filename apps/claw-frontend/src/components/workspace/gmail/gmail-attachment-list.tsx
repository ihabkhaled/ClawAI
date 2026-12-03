'use client';

import type { ReactElement } from 'react';

import type { GmailAttachmentListProps } from '@/types/gmail.types';

import { GmailAttachmentRow } from './gmail-attachment-row';

export function GmailAttachmentList({
  attachments,
  t,
}: GmailAttachmentListProps): ReactElement | null {
  if (attachments.length === 0) {
    return null;
  }
  return (
    <div className="border-border bg-muted/20 flex flex-col gap-2 rounded-md border p-3">
      <span className="text-muted-foreground text-xs font-semibold">
        {t('gmail.message.attachments', { count: String(attachments.length) })}
      </span>
      <ul className="flex flex-col gap-1">
        {attachments.map((att) => (
          <GmailAttachmentRow key={att.fileServiceFileId} attachment={att} t={t} />
        ))}
      </ul>
    </div>
  );
}
