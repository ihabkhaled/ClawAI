import { WorkspaceProvider } from '@/enums/workspace-provider.enum';

/** Product names, the same in every language. */
export const WORKSPACE_PROVIDER_NAMES: Readonly<Record<WorkspaceProvider, string>> = {
  [WorkspaceProvider.GITHUB]: 'GitHub',
  [WorkspaceProvider.GITLAB]: 'GitLab',
  [WorkspaceProvider.BITBUCKET]: 'Bitbucket',
  [WorkspaceProvider.SLACK]: 'Slack',
  [WorkspaceProvider.JIRA]: 'Jira',
  [WorkspaceProvider.CONFLUENCE]: 'Confluence',
  [WorkspaceProvider.FIGMA]: 'Figma',
  [WorkspaceProvider.CLICKUP]: 'ClickUp',
  [WorkspaceProvider.GOOGLE_DRIVE]: 'Google Drive',
  [WorkspaceProvider.GMAIL]: 'Gmail',
  [WorkspaceProvider.MICROSOFT_SHAREPOINT]: 'SharePoint',
  [WorkspaceProvider.MICROSOFT_ONEDRIVE]: 'OneDrive',
  [WorkspaceProvider.GOOGLE_CALENDAR]: 'Google Calendar',
  [WorkspaceProvider.OUTLOOK_CALENDAR]: 'Outlook Calendar',
};
