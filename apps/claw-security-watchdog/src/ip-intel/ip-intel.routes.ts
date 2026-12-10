import type { IncomingMessage } from 'node:http';

import type { RouteResult } from '../alerting/http/admin-watchdog-alerts.routes';
import { authenticateLiveAdmin } from '../alerting/http/authenticate-admin-request';
import { HttpError } from '../alerting/http/http-error';
import { lookupSessionState, type SessionStateLookup } from '../alerting/http/session-state-lookup';
import { addressTags, parseTorExitList } from './address-tags';
import { canonicalAddress, parseAddress } from './ip-address';
import { loadIpIntelFiles } from './ip-intel.config';
import {
  ADDRESS_PATH_PATTERN,
  MAX_ADDRESS_PARAM_LENGTH,
  MAX_DATABASE_BYTES,
  MAX_TOR_EXIT_BYTES,
} from './ip-intel.constants';
import type { AddressActivityReaderPort, AddressProfile, IpIntelFiles } from './ip-intel.types';
import { MongoAddressActivityReader } from './mongo-address-activity';
import { findLocation, parseRangeDatabase } from './range-database';
import { createReloadingFile } from './reloading-file';

export interface IpIntelDeps {
  reader?: AddressActivityReaderPort;
  sessions?: SessionStateLookup;
  files?: () => IpIntelFiles;
}

const loadDatabase = createReloadingFile(parseRangeDatabase, MAX_DATABASE_BYTES);
const loadTorExits = createReloadingFile(parseTorExitList, MAX_TOR_EXIT_BYTES);

function decodeAddress(raw: string): string {
  const refusal = new HttpError(400, 'INVALID_ADDRESS', 'Not an IP address');
  if (raw.length > MAX_ADDRESS_PARAM_LENGTH) throw refusal;
  let text: string;
  try {
    text = decodeURIComponent(raw);
  } catch {
    throw refusal;
  }
  if (parseAddress(text) === null) throw refusal;
  return text;
}

/**
 * `GET /api/admin/watchdog/addresses/:ip` — what our own data and the offline database file say
 * about one address. Nothing is looked up over the network.
 */
export async function routeIpIntel(
  request: IncomingMessage,
  url: URL,
  deps: IpIntelDeps = {},
): Promise<RouteResult | null> {
  const raw = ADDRESS_PATH_PATTERN.exec(url.pathname)?.[1];
  if (request.method !== 'GET' || raw === undefined) return null;
  await authenticateLiveAdmin(request.headers.authorization, deps.sessions ?? lookupSessionState);
  const text = decodeAddress(raw);
  const address = canonicalAddress(text);
  const parsed = parseAddress(address);
  const files = (deps.files ?? loadIpIntelFiles)();
  const reader = deps.reader ?? new MongoAddressActivityReader();
  const [database, torExits, activity] = await Promise.all([
    loadDatabase(files.databaseFile),
    loadTorExits(files.torExitFile),
    reader.addressActivity([...new Set([address, text, text.toLowerCase()])]),
  ]);
  const location = database === null || parsed === null ? null : findLocation(database, parsed);
  const body: AddressProfile = {
    address,
    databaseAvailable: database !== null,
    location,
    tags: addressTags({ address, location, torExits, banned: activity.bans.length > 0 }),
    ...activity,
  };
  return { statusCode: 200, body };
}
