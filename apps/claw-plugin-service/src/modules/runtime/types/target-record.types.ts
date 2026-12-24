import type { Prisma } from '../../../generated/prisma';
import type { AuthKind } from '../../../common/enums/auth-kind.enum';
import type { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import type { InstallStatus } from '../../../common/enums/install-status.enum';
import type { RiskLevel } from '../../../common/enums/risk-level.enum';
import type { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import type { ServerState } from '../../../common/enums/server-status.enum';
import type { PermissionRule } from '../../platform-connections/types/platform-connections.types';
import type { INSTALL_TARGET_SELECT } from '../constants/target-query.constants';

export type InstallTargetRow = Prisma.PluginInstallGetPayload<{
  select: typeof INSTALL_TARGET_SELECT;
}>;

/** An install of a catalog plugin, as the invoke path reads it. */
export type InstallTargetRecord = {
  installId: string;
  pluginId: string;
  status: InstallStatus;
  settings: unknown;
  slug: string;
  catalogStatus: CatalogStatus;
  globallyEnabled: boolean;
  runtimeKind: RuntimeKind;
  manifest: unknown;
  disabledTools: string[];
  credential: { kind: AuthKind; headerName: string | null; ciphertext: string } | null;
  consents: Array<{ toolName: string; level: RiskLevel }>;
  /** The user's per-tool and per-risk permissions (ASK, ALWAYS, NEVER). Absent reads as none. */
  permissions?: PermissionRule[];
  /** The tools this user's own connection listed, for an entry whose tools show only after sign-in. */
  installTools?: InstallToolRecord[];
};

/** One tool a user's connection listed after sign-in, already vetted when it was stored. */
export type InstallToolRecord = {
  name: string;
  localName: string;
  title: string;
  description: string;
  inputSchema: unknown;
  riskLevel: RiskLevel;
};

/** One of the user's own servers with the one tool being called. */
export type ServerTargetRecord = {
  serverId: string;
  ownerUserId: string;
  slug: string;
  url: string;
  authKind: AuthKind;
  status: ServerState;
  failureCount: number;
  breakerOpenedAt: Date | null;
  tool: {
    name: string;
    localName: string;
    description: string;
    inputSchema: unknown;
    riskLevel: RiskLevel;
    enabled: boolean;
    consentGranted: boolean;
  } | null;
};
