import { ClientSurface } from '@claw/shared-types';

/** The order apps are listed in: the web, then the coding agent, then unknown. */
export const CLIENT_SURFACE_ORDER: readonly ClientSurface[] = [
  ClientSurface.WEB,
  ClientSurface.VSCODE,
  ClientSurface.CLI,
  ClientSurface.UNKNOWN,
];

/** "The coding agent": the VS Code extension and its command line. */
export const CODING_AGENT_SURFACES: readonly ClientSurface[] = [
  ClientSurface.VSCODE,
  ClientSurface.CLI,
];

export const CLIENT_SURFACE_LABEL_KEYS: Readonly<Record<ClientSurface, string>> = {
  [ClientSurface.WEB]: 'clientSurface.labels.WEB',
  [ClientSurface.VSCODE]: 'clientSurface.labels.VSCODE',
  [ClientSurface.CLI]: 'clientSurface.labels.CLI',
  [ClientSurface.UNKNOWN]: 'clientSurface.labels.UNKNOWN',
};

/** What the web app calls itself at sign-in. */
export const WEB_LOGIN_CLIENT = ClientSurface.WEB;

/** The dashboard's thread count also covers the coding agent's threads (the family filter). */
export const CODING_AGENT_THREAD_ORIGIN = 'CODING_AGENT';
