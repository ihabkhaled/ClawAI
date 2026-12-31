import { BadgeVariant } from '@/enums/badge-variant.enum';
import {
  RegistrySettingAppliesAt,
  RegistrySettingChangeAction,
  RegistrySettingDanger,
  RegistrySettingDraftIssue,
} from '@/enums/registry-setting.enum';

/**
 * Where each service serves its registry settings: `GET {base}`, `PUT|DELETE {base}/:key`, `GET {base}/:key/history`.
 * Auth, payment, routing, chat, threads, thread-generation, file, research, media, agent and watchdog so far (a scope may hold a hyphen, `thread-generation`; the key prefix and the settings file carry the same name). routing-service lives under its own `/routing` prefix, which nginx already sends to it. payment-service sits under `/admin/billing` because nginx sends that prefix to it and the
 * bare `/admin` prefix to auth-service (ADR-297). A service may serve more key prefixes than its scope name:
 * `media` is image-service, under `/admin/media` (its own nginx location on both edges). `file` also returns the convert worker's `convert.*`, `office-edit.*` and `output.verify.*`, `filegen` every
 * file-generation-service key, `delivery` is workspace-service and `platform-media` live-service.
 */
export const REGISTRY_SETTINGS_API_BASES: Readonly<Record<string, string>> = {
  auth: '/admin/tunable-settings',
  payment: '/admin/billing/tunable-settings',
  routing: '/routing/tunable-settings',
  chat: '/admin/chat/tunable-settings',
  threads: '/admin/threads/tunable-settings',
  'thread-generation': '/admin/thread-generation/tunable-settings',
  file: '/files/admin/tunable-settings',
  research: '/admin/research/tunable-settings',
  filegen: '/file-generations/admin/tunable-settings',
  delivery: '/workspace/admin/tunable-settings',
  'platform-media': '/live/admin/tunable-settings',
  incident: '/incidents/admin/tunable-settings',
  media: '/admin/media/tunable-settings',
  agent: '/agent/admin/tunable-settings',
  connector: '/connectors/admin/tunable-settings',
  watchdog: '/admin/watchdog/tunable-settings',
};

/** A scope is the first part of a setting key, a service name (`auth`). Same shape the server accepts. */
// invariant(wire): the scope format is shared with the settings API and every service's registry
export const REGISTRY_SETTING_SCOPE_PATTERN = /^[a-z][a-z0-9-]{0,31}$/u;

/** A whole number written in full; the server refuses anything else for an integer setting. */
// invariant(wire): decimal integer text, the form a bigint setting travels in
export const REGISTRY_SETTING_INTEGER_PATTERN = /^-?\d+$/u;

/** The scope the admin navigation opens; the only service that has a registry so far. */
export const REGISTRY_SETTINGS_DEFAULT_SCOPE = 'auth';

export const REGISTRY_SETTING_DANGER_BADGE: Readonly<
  Record<RegistrySettingDanger, BadgeVariant | null>
> = {
  [RegistrySettingDanger.None]: null,
  [RegistrySettingDanger.Caution]: BadgeVariant.SECONDARY,
  [RegistrySettingDanger.Dangerous]: BadgeVariant.DESTRUCTIVE,
};

export const REGISTRY_SETTING_FIELD_ID_PREFIX = 'registry-setting';

/** The sentence key for each reason a typed value cannot be sent. `{min}` and `{max}` come from the server. */
export const REGISTRY_SETTING_ISSUE_KEYS: Readonly<Record<RegistrySettingDraftIssue, string>> = {
  [RegistrySettingDraftIssue.Empty]: 'registrySettings.issue.empty',
  [RegistrySettingDraftIssue.NotANumber]: 'registrySettings.issue.notANumber',
  [RegistrySettingDraftIssue.NotWhole]: 'registrySettings.issue.notWhole',
  [RegistrySettingDraftIssue.BelowMin]: 'registrySettings.issue.belowMin',
  [RegistrySettingDraftIssue.AboveMax]: 'registrySettings.issue.aboveMax',
  [RegistrySettingDraftIssue.NotAnOption]: 'registrySettings.issue.notAnOption',
};

export const REGISTRY_SETTING_DANGER_KEYS: Readonly<Record<RegistrySettingDanger, string>> = {
  [RegistrySettingDanger.None]: 'registrySettings.danger.none',
  [RegistrySettingDanger.Caution]: 'registrySettings.danger.caution',
  [RegistrySettingDanger.Dangerous]: 'registrySettings.danger.dangerous',
};

export const REGISTRY_SETTING_APPLIES_AT_KEYS: Readonly<Record<RegistrySettingAppliesAt, string>> =
  {
    [RegistrySettingAppliesAt.Live]: 'registrySettings.appliesAt.live',
    [RegistrySettingAppliesAt.NextRun]: 'registrySettings.appliesAt.nextRun',
  };

export const REGISTRY_SETTING_ACTION_KEYS: Readonly<Record<RegistrySettingChangeAction, string>> = {
  [RegistrySettingChangeAction.Update]: 'registrySettings.history.update',
  [RegistrySettingChangeAction.Reset]: 'registrySettings.history.reset',
};
