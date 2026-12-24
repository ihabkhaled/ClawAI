import { useEffect, useState } from 'react';

import type { FileWatchProblem } from '@/enums/file-watch-problem.enum';
import type { FileCardGeneration, FileGenerationListenerResult } from '@/types/file-card.types';
import { watchFileGeneration } from '@/utilities/file-watch.utility';

/** A job's live state. `problem` is set when watching gave up; a new `refreshKey` watches again. */
export function useFileGenerationListener(
  generationId: string | undefined,
  refreshKey = 0,
): FileGenerationListenerResult {
  const [generation, setGeneration] = useState<FileCardGeneration | null>(null);
  const [failure, setFailure] = useState<{ watch: string; problem: FileWatchProblem } | null>(null);
  const watch = `${generationId ?? ''}:${String(refreshKey)}`;

  useEffect(() => {
    if (!generationId) {
      return;
    }
    return watchFileGeneration(generationId, {
      onGeneration: setGeneration,
      onEvent: (payload) =>
        setGeneration((previous) =>
          previous === null
            ? previous
            : {
                ...previous,
                status: payload.status,
                provider: payload.provider ?? previous.provider,
                model: payload.model ?? previous.model,
                assets: payload.assets ?? previous.assets,
                errorCode: payload.errorCode ?? previous.errorCode,
                errorMessage: payload.errorMessage ?? previous.errorMessage,
                updatedAt: new Date().toISOString(),
              },
        ),
      onProblem: (problem) =>
        setFailure({ watch: `${generationId}:${String(refreshKey)}`, problem }),
    });
  }, [generationId, refreshKey]);

  return { generation, problem: failure?.watch === watch ? failure.problem : null };
}
