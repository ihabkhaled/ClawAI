import { WorkspaceActionType } from '../enums/workspace-action-type.enum';

/**
 * What the user (or the chain log) reads when bytes are refused before a relay. The first token is the stable
 * code file-service's own upload answers, so the frontend already maps it. `(503)` keeps the chain error
 * classifier reading an outage as TRANSIENT; neither text names a host, a signature or a file.
 */
export const UPLOAD_SCAN_REFUSAL_MESSAGES = {
  REJECTED:
    'FILE_SECURITY_CHECK_FAILED: the file was refused by the security scan and nothing was sent',
  UNAVAILABLE:
    'ANTIVIRUS_UNAVAILABLE (503): the security scan could not run, nothing was sent, try again in a minute',
} as const;

export const UPLOAD_SCAN_ERROR_CODES = {
  REJECTED: 'FILE_SECURITY_CHECK_FAILED',
  UNAVAILABLE: 'ANTIVIRUS_UNAVAILABLE',
} as const;

/** Message keys on the draft routes (the codes above are what the frontend reads). */
export const UPLOAD_SCAN_DRAFT_MESSAGE_KEYS = {
  REJECTED: 'workspace.action.upload_scan_rejected',
  UNAVAILABLE: 'workspace.action.upload_scan_unavailable',
} as const;

/** Every action type that hands file bytes to a provider under our OAuth app. */
export const BYTE_UPLOAD_ACTION_TYPES: ReadonlySet<string> = new Set([
  WorkspaceActionType.UPLOAD_ONEDRIVE,
  WorkspaceActionType.UPLOAD_SHAREPOINT,
  WorkspaceActionType.UPLOAD_DRIVE,
]);
