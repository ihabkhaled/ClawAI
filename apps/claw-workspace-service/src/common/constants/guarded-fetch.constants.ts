import {
  BITBUCKET_API_BASE,
  BITBUCKET_TOKEN_URL,
  CLICKUP_API_BASE,
  CLICKUP_TOKEN_URL,
  CONFLUENCE_API_RESOURCES,
  CONFLUENCE_TOKEN_URL,
  FIGMA_API_BASE,
  FIGMA_TOKEN_URL,
  GITHUB_API_BASE,
  GITHUB_TOKEN_URL,
  GITLAB_DEFAULT_API_BASE,
  GMAIL_API_BASE,
  GOOGLE_API_BASE,
  GOOGLE_DRIVE_API_BASE,
  GOOGLE_TOKEN_URL,
  JIRA_API_BASE,
  JIRA_TOKEN_URL,
  MICROSOFT_GRAPH_API_BASE,
  MICROSOFT_TOKEN_URL,
  SLACK_API_BASE,
  SLACK_TOKEN_URL,
} from './workspace.constants';

/**
 * The redirect statuses a download endpoint may answer with before handing
 * over the bytes. Microsoft Graph's `/content` answers 302 with a short-lived,
 * pre-authenticated CDN URL; the others are listed so a 301/303/307/308 from
 * the same endpoint takes the same checked path instead of failing oddly.
 */
export const DOWNLOAD_REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

/** The only protocol a pre-authenticated download hop may use. */
export const DOWNLOAD_HOP_PROTOCOL = 'https:';

/**
 * The provider hosts written down in code. A call to one of these (or to a `*_SERVICE_URL` host)
 * is a destination the platform chose; every OTHER base is one an administrator typed
 * (self-hosted GitLab) and is sent pinned (ADR-245). A constant missing here is only sent
 * pinned too: the list can make a call stricter by omission, never looser.
 */
export const PROVIDER_CONSTANT_HOSTS: ReadonlySet<string> = new Set(
  [
    BITBUCKET_API_BASE,
    BITBUCKET_TOKEN_URL,
    CLICKUP_API_BASE,
    CLICKUP_TOKEN_URL,
    CONFLUENCE_API_RESOURCES,
    CONFLUENCE_TOKEN_URL,
    FIGMA_API_BASE,
    FIGMA_TOKEN_URL,
    GITHUB_API_BASE,
    GITHUB_TOKEN_URL,
    GITLAB_DEFAULT_API_BASE,
    GMAIL_API_BASE,
    GOOGLE_API_BASE,
    GOOGLE_DRIVE_API_BASE,
    GOOGLE_TOKEN_URL,
    JIRA_API_BASE,
    JIRA_TOKEN_URL,
    MICROSOFT_GRAPH_API_BASE,
    MICROSOFT_TOKEN_URL,
    SLACK_API_BASE,
    SLACK_TOKEN_URL,
  ].map((url) => new URL(url).host),
);
