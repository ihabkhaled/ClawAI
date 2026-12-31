import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { REQUEST_HELPER_MIN_OUTPUT_TOKENS } from '../constants/runtime-v2-request-helper.constants';
import { ResearchGateService } from '../services/research-gate.service';
import {
  buildRequestHelperPrompt,
  formatRequestHelperBlock,
  parseRequestHelperReply,
} from '../utilities/runtime-v2-request-helper.utility';

/**
 * The request helper: on the first turn of a coding-agent run a small model works out what is asked and hands it
 * back as a labelled DATA block. It only ever returns text or null: off, blank, slow, failing and unreadable all
 * mean null, and the run goes on as before. It never touches tools or permissions.
 */
@Injectable()
export class RuntimeV2RequestHelperManager {
  private readonly logger = new Logger(RuntimeV2RequestHelperManager.name);

  constructor(
    private readonly gate: ResearchGateService,
    @Optional() private readonly settings?: CachedSettingsReader,
  ) {}

  async brief(request: string): Promise<string | null> {
    const {
      agentRequestHelperEnabled,
      agentRequestHelperMaxInputChars,
      agentRequestHelperTimeoutMs,
    } = chatSettingsRegistry.settings;
    if (!readChatSetting(this.settings, agentRequestHelperEnabled) || request.trim() === '') {
      return null;
    }
    const prompt = buildRequestHelperPrompt(
      request,
      readChatSetting(this.settings, agentRequestHelperMaxInputChars),
    );
    const timeoutMs = readChatSetting(this.settings, agentRequestHelperTimeoutMs);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs);
    });
    try {
      // The single place that decides who pays: a planner call is on the platform, never the user's credit.
      const answered = this.gate.askPlanner(
        prompt,
        REQUEST_HELPER_MIN_OUTPUT_TOKENS,
        parseRequestHelperReply,
        // Also ends the request itself when the wait is over, so no late answer is paid for.
        timeoutMs,
      );
      const brief = await Promise.race([answered, expired]);
      return brief === null ? null : formatRequestHelperBlock(brief);
    } catch {
      this.logger.warn('brief: the request helper failed, the run continues without it');
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
}
