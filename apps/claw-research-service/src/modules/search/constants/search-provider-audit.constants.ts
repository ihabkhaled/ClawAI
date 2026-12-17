import { AuditAction } from '@claw/shared-types';

import { SearchProviderAuditEvent } from '../../../common/enums/search-provider-audit-event.enum';

/** The audit action each provider event is filed under. */
export const SEARCH_PROVIDER_AUDIT_ACTIONS: ReadonlyMap<SearchProviderAuditEvent, AuditAction> =
  new Map([
    [SearchProviderAuditEvent.CREATED, AuditAction.CREATE],
    [SearchProviderAuditEvent.UPDATED, AuditAction.UPDATE],
    [SearchProviderAuditEvent.DUPLICATED, AuditAction.CREATE],
    [SearchProviderAuditEvent.VENDOR_KEY_SET, AuditAction.SETTINGS_CHANGE],
    [SearchProviderAuditEvent.ARCHIVED, AuditAction.DELETE],
    [SearchProviderAuditEvent.CREDIT_CLEARED, AuditAction.SETTINGS_CHANGE],
    [SearchProviderAuditEvent.CREDIT_EXHAUSTED, AuditAction.SETTINGS_CHANGE],
  ]);

/** invariant(unit): the fixed, harmless sentence the admin Try button sends, so a try never sends anything of a user's. */
export const PROVIDER_TRY_QUERY = 'best open source vector database';

/** invariant(unit): how many results the Try button shows. */
export const PROVIDER_TRY_RESULTS = 3;

/** invariant(notification): auth keeps `(userId, dedupeKey)` unique, so one outage of one vendor tells each admin once. */
export const CREDIT_NOTICE_KEY_PREFIX = 'sp-credit:';

/** The provider screen, where the mark is cleared. */
export const CREDIT_NOTICE_LINK = '/research/providers';

/** invariant(audit): the actor of an event the system itself raised (a vendor said it is out of credit), not a person. */
export const SEARCH_PROVIDER_SYSTEM_ACTOR = 'system';
