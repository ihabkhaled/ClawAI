import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { CURATED_PLACEHOLDER_TOOL } from '../../admin-curation/constants/curation.constants';
import { type PluginManifest } from '../../catalog/schemas/plugin-manifest.schema';
import { type Locale } from '@claw/shared-types';
import { localizeTranslations } from '../../catalog/utilities/localize-translations.utility';
import {
  type ConnectableEntryRecord,
  type ConnectionToolView,
  type ConnectionView,
  type OwnedInstallRecord,
} from '../types/platform-connections.types';
import { effectivePermission } from '../utilities/effective-permission.utility';
import { PlatformAppMode } from '../../admin-curation/types/platform-seed.types';

/** Builds the connection rows. Pure: it never reads a credential and never returns one. */
@Injectable()
export class ConnectionPresenterManager {
  present(input: {
    entry: ConnectableEntryRecord;
    manifest: PluginManifest;
    install: OwnedInstallRecord | null;
    mode: PlatformAppMode;
    appReady: boolean;
    locale: Locale;
  }): ConnectionView {
    const { entry, manifest, install } = input;
    const text = localizeTranslations(manifest.translations, input.locale);
    const afterSignIn = this.listsAfterSignIn(manifest);
    const connected =
      install !== null && (manifest.auth.kind === AuthKind.NONE || install.hasCredential);
    return {
      slug: entry.slug,
      name: text.name,
      iconKey: entry.iconKey,
      category: entry.category,
      connected,
      needsAdminSetup: input.mode === PlatformAppMode.ADMIN_APP && !input.appReady,
      toolsAfterSignIn: afterSignIn,
      installId: install?.installId ?? null,
      tools: this.toolsOf(entry, manifest, install, afterSignIn),
    };
  }

  /** A published entry whose only tool is the admin-disabled stand-in lists its tools after sign-in. */
  listsAfterSignIn(manifest: PluginManifest): boolean {
    return manifest.tools.every((tool) => tool.name === CURATED_PLACEHOLDER_TOOL);
  }

  private toolsOf(
    entry: ConnectableEntryRecord,
    manifest: PluginManifest,
    install: OwnedInstallRecord | null,
    afterSignIn: boolean,
  ): ConnectionToolView[] {
    const listed = afterSignIn
      ? (install?.installTools ?? [])
      : manifest.tools.filter((tool) => !entry.disabledTools.includes(tool.name));
    return listed.map((tool) => this.toolView(tool.name, tool.title, tool.riskLevel, install));
  }

  private toolView(
    name: string,
    title: string,
    risk: RiskLevel,
    install: OwnedInstallRecord | null,
  ): ConnectionToolView {
    const stored = effectivePermission(install?.permissions, name, risk);
    const granted =
      install?.consents.some(
        (consent) =>
          consent.toolName === name && consent.level === risk && risk !== RiskLevel.DESTRUCTIVE,
      ) === true;
    // A tool-level Always only stands while the tool has the risk it had when it was allowed (a tool
    // re-curated to a higher risk is asked again); a class-level Always is about the class, not the tool.
    const ownRule = install?.permissions.find((rule) => rule.toolName === name);
    const lapsed =
      ownRule?.permission === ToolPermission.ALWAYS &&
      ownRule.grantedRisk !== null &&
      ownRule.grantedRisk !== undefined &&
      ownRule.grantedRisk !== risk;
    const permission = this.shown(stored, granted, lapsed);
    return { name, title, risk, permission };
  }

  private shown(stored: ToolPermission, granted: boolean, lapsed: boolean): ToolPermission {
    if (lapsed) return ToolPermission.ASK;
    return stored === ToolPermission.ASK && granted ? ToolPermission.ALWAYS : stored;
  }
}
