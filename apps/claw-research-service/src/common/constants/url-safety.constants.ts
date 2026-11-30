/**
 * The host sets and protocols the SSRF guard works from.
 *
 * These matter more since 2026-09-11, when a URL a USER typed first became
 * reachable by the fetcher. Before that every URL the fetcher saw had come from
 * a search provider, so "syntactic check, no DNS" was a defensible depth. It is
 * not defensible against an address someone chose on purpose.
 */

export const ALLOWED_OUTBOUND_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);
