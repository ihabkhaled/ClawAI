import { lookup } from 'node:dns/promises';

/** Longest wait for the DNS answer that tells whether a pasted link's host is internal; slow reads as "not". */
export const INTERNAL_TARGET_DNS_TIMEOUT_MS = 2000;

/** Tests replace `resolve`; nothing in production code does. */
export const hostLookup = {
  resolve: async (host: string): Promise<string[]> =>
    (await lookup(host, { all: true, verbatim: true })).map((answer) => answer.address),
};
