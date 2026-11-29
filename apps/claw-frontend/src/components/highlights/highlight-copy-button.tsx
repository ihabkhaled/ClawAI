'use client';

import { Check, Copy } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useCopyButton } from '@/hooks/ui/use-copy-button';
import type { HighlightCopyButtonProps } from '@/types/highlight-component.types';

/** Copy with translated words for both states. */
export function HighlightCopyButton({
  text,
  label,
  copiedLabel,
}: HighlightCopyButtonProps): React.ReactElement {
  const { copied, onClick } = useCopyButton(text);
  return (
    <Button
      variant="outline"
      size="sm"
      className="touch:min-h-11 shrink-0 gap-1"
      onClick={() => void onClick()}
    >
      {copied ? (
        <Check className="text-success h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span aria-live="polite">{copied ? copiedLabel : label}</span>
    </Button>
  );
}
