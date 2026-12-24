/**
 * The enums that are also database columns. They come from the generated Prisma client so a value can never drift
 * from the schema; every incidents module imports them from here, not from `generated/prisma`.
 */
export {
  IncidentEventType,
  IncidentOsFamily,
  IncidentOutcome,
  IncidentQuarantineReason,
  IncidentSeverity,
  IncidentState,
  IncidentTrustStatus,
  FixRequestState,
  InstallationKeyStatus,
} from '../../../generated/prisma';
