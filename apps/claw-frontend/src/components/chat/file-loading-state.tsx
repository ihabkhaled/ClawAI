import { Loader2 } from 'lucide-react';

import type { FileLoadingStateProps } from '@/types';

export function FileLoadingState({ status, format }: FileLoadingStateProps): React.ReactElement {
  return (
    <div className="border-border bg-muted/30 rounded-xl border p-4" role="status">
      <div className="flex items-center gap-3">
        <div className="bg-muted flex h-10 w-10 shrink-0 items-center justify-center rounded-lg">
          <Loader2 className="text-muted-foreground h-5 w-5 animate-spin" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-medium">{status}</div>
          {format ? (
            <div className="text-muted-foreground text-xs">
              <bdi>{format.toUpperCase()}</bdi>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
