import {
  OAUTH_WELL_KNOWN_OPENID,
  OAUTH_WELL_KNOWN_RESOURCE,
  OAUTH_WELL_KNOWN_SERVER,
} from '../constants/oauth-discovery.constants';

function pathOf(url: URL): string {
  return url.pathname === '/' ? '' : url.pathname.replace(/\/+$/, '');
}

/** `https://host/path` without query or fragment, no trailing slash: the form two addresses are compared in. */
export function canonicalAddress(raw: string): string | null {
  try {
    const url = new URL(raw);
    return `${url.origin}${pathOf(url)}`;
  } catch {
    return null;
  }
}

/** RFC 8414 and RFC 9728 put the well-known segment between the host and the path. */
function insertWellKnown(base: URL, suffix: string): string {
  return `${base.origin}/.well-known/${suffix}${pathOf(base)}`;
}

/** Where a server's protected-resource metadata may be: with its path, then at the root. */
export function resourceMetadataCandidates(server: URL): string[] {
  const withPath = insertWellKnown(server, OAUTH_WELL_KNOWN_RESOURCE);
  const atRoot = `${server.origin}/.well-known/${OAUTH_WELL_KNOWN_RESOURCE}`;
  return withPath === atRoot ? [atRoot] : [withPath, atRoot];
}

/** Where an issuer's metadata may be, in the order the MCP specification lists them. */
export function issuerMetadataCandidates(issuer: URL): string[] {
  const path = pathOf(issuer);
  if (path === '') {
    return [
      `${issuer.origin}/.well-known/${OAUTH_WELL_KNOWN_SERVER}`,
      `${issuer.origin}/.well-known/${OAUTH_WELL_KNOWN_OPENID}`,
    ];
  }
  return [
    insertWellKnown(issuer, OAUTH_WELL_KNOWN_SERVER),
    insertWellKnown(issuer, OAUTH_WELL_KNOWN_OPENID),
    `${issuer.origin}${path}/.well-known/${OAUTH_WELL_KNOWN_OPENID}`,
  ];
}

/** The `resource_metadata` value of a `WWW-Authenticate: Bearer ...` header (RFC 9728 section 5.1), or null. */
export function resourceMetadataFromChallenge(header: string | null): string | null {
  if (header === null) return null;
  const match = /resource_metadata\s*=\s*"([^"]{1,2048})"/i.exec(header);
  return match?.[1] ?? null;
}

/** A resource identifies the server when it is the same address or a parent path of it on the same origin. */
export function resourceCoversServer(resource: string, server: string): boolean {
  const a = canonicalAddress(resource);
  const b = canonicalAddress(server);
  return a !== null && b !== null && (a === b || b.startsWith(`${a}/`));
}

export function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}
