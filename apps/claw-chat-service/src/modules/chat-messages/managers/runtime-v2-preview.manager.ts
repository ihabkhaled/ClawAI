import { Logger } from '@nestjs/common';
import { type CachedSettingsReader } from '@claw/shared-settings';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { type RuntimeV2Store } from '../repositories/runtime-v2.store';
import type { RuntimeV2Preview } from '../types/runtime-v2-preview.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import { AnswerPreviewGate } from '../utilities/answer-preview-gate.utility';
import { createRuntimeV2Identity } from '../utilities/runtime-v2-identity.utility';

/**
 * The temporary live preview of one paid call of a coding agent (ADR-337). It writes `model.preview` events into the
 * run journal; the final `model.delta` stays the only answer. Every write is best effort: a preview that cannot be
 * written never fails a turn that is being paid for.
 */
export class RuntimeV2PreviewManager {
  private readonly logger = new Logger(RuntimeV2PreviewManager.name);

  constructor(
    private readonly store: RuntimeV2Store,
    private readonly settings: CachedSettingsReader | undefined,
  ) {}

  /** Undefined when the preview is switched off or the run holds no claim: the call then stays buffered. */
  open(binding: RuntimeV2BoundInput): RuntimeV2Preview | undefined {
    const { agentPreviewEnabled, agentPreviewFlushMs, agentPreviewMaxEventsPerRun } =
      chatSettingsRegistry.settings;
    const { claimId } = binding;
    if (claimId === undefined || !readChatSetting(this.settings, agentPreviewEnabled)) {
      return undefined;
    }
    const flushMs = readChatSetting(this.settings, agentPreviewFlushMs);
    const maxEvents = readChatSetting(this.settings, agentPreviewMaxEventsPerRun);
    const turnId = createRuntimeV2Identity('turn');
    const gate = new AnswerPreviewGate();
    let writes: Promise<unknown> = Promise.resolve();
    let flushedAt = 0;
    let shown = false;
    let accepted = '';
    let withdrawn = false;
    const write = (text: string, hidden: boolean): void => {
      writes = writes
        .then(async () => {
          const input = { ...binding, claimId, turnId, text, hidden, maxEvents };
          if (await this.store.appendPreview(input)) accepted += text;
        })
        .catch((error: unknown) => {
          this.logger.warn(
            `Preview not written for run ${binding.runId}: ${
              error instanceof Error ? error.name : 'UnknownError'
            }`,
          );
        });
    };
    return {
      sink: {
        text: (delta) => {
          if (withdrawn) return;
          gate.push(delta);
          if (Date.now() - flushedAt < flushMs) return;
          const piece = gate.take();
          if (piece === '') return;
          flushedAt = Date.now();
          shown = true;
          write(piece, false);
        },
        toolCall: () => {
          if (withdrawn) return;
          withdrawn = true;
          if (shown) write('', true);
        },
        shown: async () => {
          await writes;
          return accepted;
        },
      },
      // Awaited before the call returns, so no preview can land after the answer it previews.
      close: async () => {
        await writes;
      },
    };
  }
}
