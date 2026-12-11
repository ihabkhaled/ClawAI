import { setBounded } from '../../watchers/bounded-map';
import type { DetectorFinding } from '../../watchers/log/types';
import { SIGNAL_KINDS } from '../signals.constants';
import { loadKnownSecrets } from './secret-leak.config';
import { findSecretShapes, type KnownSecrets } from './secret-shapes';

/** One event per shape and place in this long. */
const REPEAT_MS = 6 * 60 * 60_000;
const MAX_TRACKED = 500;

export type SecretPlaceType = 'nginx-access' | 'nginx-error' | 'os-auth' | 'app' | 'response';

export interface SecretPlace {
  type: SecretPlaceType;
  /** A log file path, or the path of the page that was fetched. Never request text. */
  where: string;
  /** The address of the request, for a request log line. */
  address?: string;
}

const PLACE_NAMES: Readonly<Record<SecretPlaceType, string>> = {
  'nginx-access': 'the web access log',
  'nginx-error': 'the web error log',
  'os-auth': 'the server sign-in log',
  app: 'an application log',
  response: 'a public web response',
};

/** Only our own programs write these, so a key shape there did not come from a stranger's request. */
const OWN_OUTPUT: readonly SecretPlaceType[] = ['app', 'response'];

/**
 * Looks for our key shapes in one piece of text. The finding says WHICH shape and WHERE; the text
 * itself is never put in it.
 */
export class SecretLeakDetector {
  private readonly reported = new Map<string, number>();

  constructor(private readonly known: KnownSecrets = loadKnownSecrets()) {}

  observe(text: string, place: SecretPlace, atMs: number): DetectorFinding[] {
    return findSecretShapes(text, this.known).flatMap((match) => {
      const key = `${match.id}|${place.where}`;
      const last = this.reported.get(key);
      if (last !== undefined && atMs - last < REPEAT_MS) return [];
      setBounded(this.reported, key, atMs, MAX_TRACKED);
      // Anyone can type a key-shaped string into a request, so an unverified one there is only a hint.
      const sure = match.verified || OWN_OUTPUT.includes(place.type);
      return [
        {
          severity: sure ? ('confirmed-threat' as const) : ('suspicious' as const),
          kind: SIGNAL_KINDS.SECRET_LEAKED,
          source: `secret-leak:${place.type}`,
          summary: `A ${match.label} appeared in ${PLACE_NAMES[place.type]} (${place.where})`,
          evidence: {
            shape: match.id,
            verified: match.verified,
            place: place.type,
            where: place.where,
            ...(place.address === undefined ? {} : { address: place.address }),
          },
        },
      ];
    });
  }
}
