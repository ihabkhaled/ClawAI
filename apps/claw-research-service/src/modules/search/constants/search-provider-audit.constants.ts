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
    [SearchProviderAuditEvent.TEMPLATE_UPDATED, AuditAction.UPDATE],
  ]);

/** invariant(unit): the fixed, harmless sentence the admin Try button sends, so a try never sends anything of a user's. */
export const PROVIDER_TRY_QUERY = 'best open source vector database';

/** The sentence the Try button shows when the vendor says its account is out of credit (the row is marked and the admins told once, as in a search). */
export const PROVIDER_TRY_OUT_OF_CREDIT =
  'The vendor account is out of credit. The row is marked; clear it after you top up.';

/** invariant(unit): how many results the Try button shows. */
export const PROVIDER_TRY_RESULTS = 3;

/** invariant(notification): auth keeps `(userId, dedupeKey)` unique, so one outage of one vendor tells each admin once. */
export const CREDIT_NOTICE_KEY_PREFIX = 'sp-credit:';

/** The provider screen, where the mark is cleared. */
export const CREDIT_NOTICE_LINK = '/research/providers';

/** invariant(audit): the actor of an event the system itself raised (a vendor said it is out of credit), not a person. */
export const SEARCH_PROVIDER_SYSTEM_ACTOR = 'system';

/**
 * invariant(unit): the stored sentence of a vendor row that was switched off for being out of credit. The recheck switches
 * back on only a row that still carries exactly this sentence, so a row an admin turned off for another reason stays off.
 */
export const CREDIT_OUT_VALIDATION_ERROR =
  'The vendor account is out of credit. Top it up, then switch this row on.';

/** invariant(unit): how often the recheck looks for marks that are due (the wait itself is the credit recheck setting). */
export const CREDIT_RECHECK_TICK_MS = 300_000;

/** invariant(unit): the recheck setting is in minutes. */
export const CREDIT_RECHECK_MS_PER_MINUTE = 60_000;
