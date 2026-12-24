import { Logger } from '@nestjs/common';
import type { CachedSettingsReader } from '@claw/shared-settings';
import { PLAN_SLUG_FREE } from '@claw/shared-constants';
import { PaygSurface } from '@claw/shared-types';

import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { VendorToolKind } from '../../vendor-tools/enums/vendor-tool.enums';
import type {
  VendorToolAllowed,
  VendorToolRates,
  VendorToolSettingKey,
  VendorToolSettings,
} from '../../vendor-tools/types/vendor-tool.types';
import {
  buildVendorToolSettings,
  decideVendorTool,
  freeCodeNextToSearch,
} from '../../vendor-tools/utilities/vendor-tool-policy.utility';
import { VendorToolRatesClient } from '../clients/vendor-tool-rates.client';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { VendorToolsApplyInput } from '../types/vendor-tools-apply.types';
import type { VendorToolsTurn } from '../types/vendor-tools-turn.types';
import {
  isConnectedAppTurn,
  turnAlreadySearched,
  turnWebSearchOff,
} from '../utilities/turn-web-search.utility';
import { buildVendorToolsTurn } from '../utilities/vendor-tools-turn.utility';
import { walletCovers } from '../utilities/vendor-wallet.utility';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import { normalizePaygProvider } from '../utilities/payg-metering.utility';
import type { AccessControlService } from '../services/access-control.service';

/**
 * The one place that decides, per model call, which of the provider's own tools go into the request. The policy
 * itself is pure (`decideVendorTool`); this reads what it needs (settings, the user's plan and wallet, the model's
 * price row, what the turn already did) and returns the call's options with the tool fields added, or the options
 * untouched. Every doubt (an unreadable plan, an unreachable price list, an unsupported provider) is "no tool".
 */
export class VendorToolsManager {
  private readonly logger = new Logger(VendorToolsManager.name);

  private readonly rates = new VendorToolRatesClient();

  constructor(
    private readonly accessControl: AccessControlService,
    private readonly settings: CachedSettingsReader | undefined,
  ) {}

  /** The settings, read at the moment of the call so an admin change reaches the next answer. */
  readSettings(): VendorToolSettings {
    return buildVendorToolSettings((key) => this.readKey(key));
  }

  private readKey(key: VendorToolSettingKey): number | boolean {
    const { settings } = chatSettingsRegistry;
    switch (key) {
      case 'chat.vendorToolsEnabled':
        return readChatSetting(this.settings, settings.vendorToolsEnabled);
      case 'chat.vendorToolsFreePlanEnabled':
        return readChatSetting(this.settings, settings.vendorToolsFreePlanEnabled);
      case 'chat.vendorWebSearchEnabled':
        return readChatSetting(this.settings, settings.vendorWebSearchEnabled);
      case 'chat.vendorCodeExecutionEnabled':
        return readChatSetting(this.settings, settings.vendorCodeExecutionEnabled);
      case 'chat.vendorWebSearchesPerAnswer':
        return readChatSetting(this.settings, settings.vendorWebSearchesPerAnswer);
      case 'chat.vendorCodeRunsPerAnswer':
        return readChatSetting(this.settings, settings.vendorCodeRunsPerAnswer);
      case 'chat.vendorToolResultTokensPerUse':
        return readChatSetting(this.settings, settings.vendorToolResultTokensPerUse);
      case 'chat.vendorToolMaxSources':
        return readChatSetting(this.settings, settings.vendorToolMaxSources);
      case 'chat.vendorWebFetchMaxContentTokens':
        return readChatSetting(this.settings, settings.vendorWebFetchMaxContentTokens);
    }
  }

  async apply(input: VendorToolsApplyInput): Promise<ExecutionOptions | undefined> {
    if (input.options?.vendorToolsOff === true) {
      return input.options;
    }
    try {
      const turn = await this.decideTurn(input);
      return turn === undefined ? input.options : { ...this.baseOptions(input.options), ...turn };
    } catch (error: unknown) {
      this.logger.warn(
        `apply: ${input.provider}/${input.model} no vendor tool — ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return input.options;
    }
  }

  private baseOptions(options: ExecutionOptions | undefined): ExecutionOptions {
    return options ?? { fastPathEnabled: false, applyShortResponseConstraint: false };
  }

  private async decideTurn(input: VendorToolsApplyInput): Promise<VendorToolsTurn | undefined> {
    const settings = this.readSettings();
    const userId = input.context.userId;
    if (!settings.allEnabled || typeof userId !== 'string' || userId.length === 0) return undefined;
    const entitlements = await this.accessControl.entitlementsFor(userId);
    const priceRow = await this.rates.read(normalizePaygProvider(input.provider), input.model);
    const inputRate = priceRow.inputPerMillionMicroUsd;
    if (inputRate === null || inputRate <= 0) return undefined;
    const plan = entitlements.plan;
    const paidPlan = plan !== null && plan.slug !== PLAN_SLUG_FREE && !plan.isTrialExpired;
    const allowed = this.allowedTools(input, settings, paidPlan, priceRow.rates);
    if (allowed.length === 0 || !walletCovers(entitlements, allowed)) return undefined;
    return buildVendorToolsTurn({
      provider: input.provider,
      nativeAnthropicBody: input.options?.anthropicPromptCache === true,
      allowed,
      settings,
      inputPerMillionMicroUsd: inputRate,
    });
  }

  // The pure policy, once per tool kind; the reason a tool is off goes to the debug log.
  private allowedTools(
    input: VendorToolsApplyInput,
    settings: VendorToolSettings,
    paidPlan: boolean,
    rates: VendorToolRates,
  ): VendorToolAllowed[] {
    const { options, context } = input;
    const base = {
      provider: input.provider,
      surface: input.surface,
      routingMode: undefined,
      localOnlyThread: currentLocalOnlyTurn() !== undefined,
      codingAgent: input.paygSurface === PaygSurface.CODING_AGENT,
      paidPlan,
      answerCall: true,
      otherToolsOffered:
        (options?.toolCatalog?.length ?? 0) > 0 ||
        (context.pluginRefs?.length ?? 0) > 0 ||
        (context.toolTurns?.length ?? 0) > 0,
      ownSearchRan: turnAlreadySearched(context),
      webOff: turnWebSearchOff(context),
      connectedApp: isConnectedAppTurn(context),
      rates,
      settings,
    };
    const allowed: VendorToolAllowed[] = [];
    for (const kind of [VendorToolKind.WEB_SEARCH, VendorToolKind.CODE_EXECUTION]) {
      const decision = decideVendorTool({ ...base, kind });
      if (decision.allowed) {
        allowed.push(decision);
      } else {
        this.logger.debug(
          `allowedTools: ${input.provider}/${input.model} ${kind} off - ${decision.reason}`,
        );
      }
    }
    return freeCodeNextToSearch(input.provider, allowed);
  }
}
