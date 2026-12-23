import type { EdgeLogFields, ParsedNginxAccessLine } from '../types';

/**
 * Parses the `claw_edge` access log format defined in `infra/nginx/nginx.conf`:
 *
 *   $remote_addr - $remote_user [$time_local] "$request" $status $body_bytes_sent
 *   "$http_referer" "$http_user_agent"
 *   rid=$request_id rt=$request_time ust="$upstream_status" uaddr="$upstream_addr"
 *   host="$host" rlen=$request_length probe=$claw_scanner_probe limit=$limit_req_status
 *   crawler=$claw_crawler_claimed verdict=$claw_crawler_verdict
 *
 * This is nginx's "combined" format plus trailing `key=value` fields, so one parser covers
 * `claw_edge`, `claw_media`, `claw_oauth` and `claw_plugin_oauth`. Lines written before format v2 have no
 * `rid=` ... `limit=` block, and lines older still have no `crawler=`; both are accepted.
 */
// `$remote_user` is whatever a Basic header says, and nginx writes its spaces and brackets as they
// are, so it is skipped as "anything up to the last [time] before the first quote". A stricter skip
// would let one header make a request unreadable to every detector.
const ACCESS_LINE_RE = /^(\S+) - [^"]*\[([^[\]"]+)\] "([^"]*)" (\S+) (\S+) "([^"]*)" "([^"]*)"/;
// Every field ends at a literal separator, so matching is linear. nginx writes a quote inside a
// value as `\x22`, so request text cannot close a quoted field early.
const EDGE_FIELDS_RE =
  /^ rid=(\S*) rt=(\S*) ust="([^"]*)" uaddr="([^"]*)" host="([^"]*)" rlen=(\S*) probe=(\S*) limit=(\S*)/;
const CRAWLER_FIELDS_RE = /^ crawler=(\S*) verdict=(\S*)/;

const NGINX_MONTHS: Record<string, number> = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11,
};

/** Parses nginx's `$time_local` format: `10/Dec/2026:13:45:01 +0000`. */
export function parseNginxTimeLocal(value: string): Date | null {
  const match = /^(\d{2})\/(\w{3})\/(\d{4}):(\d{2}):(\d{2}):(\d{2}) ([+-]\d{4})$/.exec(value);
  if (!match) return null;
  const [, day, monthName, year, hour, minute, second, tz] = match;
  if (
    day === undefined ||
    monthName === undefined ||
    year === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined ||
    tz === undefined
  ) {
    return null;
  }

  // `monthName` is captured by `/^(\d{2})\/(\w{3})\/.../` above — exactly 3 characters — so it
  // can never equal `__proto__`/`constructor`/any other prototype property name (all longer than
  // 3 chars); `NGINX_MONTHS` is also a closed Jan-Dec lookup, read-only here.
  // eslint-disable-next-line security/detect-object-injection
  const month = NGINX_MONTHS[monthName];
  if (month === undefined) return null;

  const tzSign = tz.startsWith('-') ? -1 : 1;
  const tzHours = Number.parseInt(tz.slice(1, 3), 10);
  const tzMinutes = Number.parseInt(tz.slice(3, 5), 10);
  const tzOffsetMs = tzSign * (tzHours * 60 + tzMinutes) * 60_000;
  const utcMs = Date.UTC(
    Number.parseInt(year, 10),
    month,
    Number.parseInt(day, 10),
    Number.parseInt(hour, 10),
    Number.parseInt(minute, 10),
    Number.parseInt(second, 10),
  );
  return new Date(utcMs - tzOffsetMs);
}

/**
 * Splits nginx's `$request` ("GET /path HTTP/1.1") into method/target/protocol.
 * A malicious or malformed request can carry a literal (unencoded) space in
 * its target, so this takes the first token as the method and the last as
 * the protocol, keeping everything in between as the path/query — rather
 * than a naive `split(' ')`, which would chop a payload like
 * `GET /search?q=' OR 1=1 HTTP/1.1` into the wrong pieces.
 */
function splitRequestLine(request: string): { method: string; path: string; protocol: string } {
  const match = /^(\S+) (.+) (\S+)$/.exec(request);
  if (match) {
    const [, method, path, protocol] = match;
    if (method !== undefined && path !== undefined && protocol !== undefined) {
      return { method, path, protocol };
    }
  }
  const [method, path, protocol] = request.split(' ');
  return { method: method ?? '', path: path ?? '', protocol: protocol ?? '' };
}

/** nginx writes `-` for a variable that has no value. */
function logged(value: string | undefined): string {
  return value === undefined || value === '-' ? '' : value;
}

function loggedNumber(value: string | undefined): number | null {
  const text = logged(value);
  const parsed = Number(text);
  return text !== '' && Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseEdgeFields(match: RegExpExecArray): EdgeLogFields {
  const [, requestId, requestTime, upstreamStatus, upstreamAddr, host, length, probe, limit] =
    match;
  return {
    requestId: logged(requestId),
    requestTime: loggedNumber(requestTime),
    upstreamStatus: logged(upstreamStatus),
    upstreamAddr: logged(upstreamAddr),
    host: logged(host),
    requestLength: loggedNumber(length),
    scannerProbe: probe === '1' || probe === '0' ? probe === '1' : null,
    limitReqStatus: logged(limit),
  };
}

export function parseNginxAccessLine(line: string): ParsedNginxAccessLine | null {
  const match = ACCESS_LINE_RE.exec(line);
  if (!match) return null;
  const [, remoteAddr, timeLocal, request, status, bytesSent, referer, userAgent] = match;
  if (
    remoteAddr === undefined ||
    timeLocal === undefined ||
    request === undefined ||
    status === undefined ||
    bytesSent === undefined ||
    referer === undefined ||
    userAgent === undefined
  ) {
    return null;
  }

  const { method, path, protocol } = splitRequestLine(request);
  const afterCombined = line.slice(match[0].length);
  const edge = EDGE_FIELDS_RE.exec(afterCombined);
  const crawler = CRAWLER_FIELDS_RE.exec(afterCombined.slice(edge?.[0].length ?? 0));

  return {
    kind: 'nginx-access',
    time: parseNginxTimeLocal(timeLocal),
    remoteAddr,
    method,
    path,
    protocol,
    // An unreadable status must not drop the line: the detectors still see it and report it as unknown.
    status: /^\d{3}$/.test(status) ? Number.parseInt(status, 10) : 0,
    bytesSent: /^\d+$/.test(bytesSent) ? Number.parseInt(bytesSent, 10) : -1,
    referer,
    userAgent,
    crawlerClaimed: crawler?.[1] ?? '',
    crawlerVerdict: crawler?.[2] ?? '',
    ...(edge ? { edge: parseEdgeFields(edge) } : {}),
    raw: line,
  };
}
