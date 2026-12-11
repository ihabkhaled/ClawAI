import type {
  EventPattern,
  PluginEventBase,
  PluginInstalledPayload,
  PluginInvokedPayload,
  PluginServerNeedsReviewPayload,
  PluginServerRegisteredPayload,
  PluginUninstalledPayload,
} from '@claw/shared-types';

/** What a caller hands the events manager; it adds the event id and the time. */
type EventBody<T extends PluginEventBase> = Omit<T, 'eventId' | 'occurredAt'>;

/** The events this service publishes, and what each one carries. */
export type PluginEventPayloads = {
  [EventPattern.PLUGIN_INSTALLED]: EventBody<PluginInstalledPayload>;
  [EventPattern.PLUGIN_UNINSTALLED]: EventBody<PluginUninstalledPayload>;
  [EventPattern.PLUGIN_INVOKED]: EventBody<PluginInvokedPayload>;
  [EventPattern.PLUGIN_SERVER_REGISTERED]: EventBody<PluginServerRegisteredPayload>;
  [EventPattern.PLUGIN_SERVER_NEEDS_REVIEW]: EventBody<PluginServerNeedsReviewPayload>;
};
