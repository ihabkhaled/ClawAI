'use client';

import { Info } from 'lucide-react';

import { useTranslation } from '@/lib/i18n';

// Stands where the live text was after a reconnect came back with frames missing
// (ADR-287). The stored answer replaces the whole live panel when it arrives.
export function ReplayGapNotice(): React.ReactElement {
  const { t } = useTranslation();

  return (
    <div
      role="status"
      className="border-border bg-muted/50 text-muted-foreground flex items-start gap-2 rounded-lg border px-3 py-2 text-xs"
    >
      <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">{t('chat.stream.replayGap')}</span>
    </div>
  );
}
