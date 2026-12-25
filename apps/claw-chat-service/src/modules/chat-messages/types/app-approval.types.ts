import type { PluginToolRiskLevel } from '@claw/shared-types';

import type { PluginConsentState } from '../enums/plugin-consent-state.enum';
import type { PluginConsentOptions } from './plugin-consent.types';

/**
 * The permission question of an agent run, as its run journal carries it: the same open request of plugin-service
 * that the web card shows, so the client answers it on the same route. Never the call id or the argument hash.
 */
export type AppApprovalQuestion = {
  requestId: string;
  appName: string;
  toolName: string;
  toolTitle: string;
  riskLevel: PluginToolRiskLevel;
  /** plugin-service's redacted, length-capped view of the arguments the resumed call sends. */
  argsPreview: string;
  /** A private run: the preview is not in the journal (it is empty here), a short lease holds it. */
  previewHeld?: true;
  expiresAt: string;
  options: PluginConsentOptions;
};

export type AppApprovalNotice =
  | { readonly type: 'app.approval.requested'; readonly payload: AppApprovalQuestion }
  | {
      readonly type: 'app.approval.resolved';
      readonly payload: { readonly requestId: string; readonly outcome: PluginConsentState };
    };

export type AppApprovalListener = (notice: AppApprovalNotice) => Promise<void>;
