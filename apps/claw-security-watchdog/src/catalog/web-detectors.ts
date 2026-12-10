import type { DetectorCatalogEntry } from './detector-catalog.types';

/** Web requests: what the log and nginx watchers read from the edge's access logs and config. */
export const WEB_DETECTORS: Readonly<Record<string, DetectorCatalogEntry>> = {
  'attack-served': {
    watcher: 'log',
    title: 'An attack request was answered with content',
    meaning:
      'A request tried to read files outside the website (path traversal or a system file), and the server answered with content (a 2xx status). Treat it as an incident until you know what was sent back.',
    falsePositives:
      'A page that answers every unknown address with the same normal page can return a success status without giving anything away.',
    check:
      'Look at the status and the number of bytes returned. Repeat the request against a test copy, never the live site, and see whether the content is a real file.',
    escalate:
      'Always. If a real file came back, block the address, fix the route and replace any password or key that was in the file.',
  },
  'attack-signature': {
    watcher: 'log',
    title: 'A request carried attack text',
    meaning:
      'A request contained SQL injection, cross-site scripting or path traversal text. The recorded outcome (refused at the edge, rate-limited, refused, not found, redirected, served, server error or unknown) says whether it got anything back, and when nothing came back it is low.',
    falsePositives:
      'Automated internet scanners send these all day. A user searching for text that looks like code or SQL can also match.',
    check:
      'Read the outcome first. Then read the request path and see whether the same address sent other requests that succeeded.',
    escalate:
      'When the outcome is served, server error or unknown, or when the same address later signs in or reaches a protected page.',
  },
  'probe-succeeded': {
    watcher: 'log',
    title: 'A request for a secret file was served',
    meaning:
      'Someone asked for a file that should never be public, such as an environment file, a Git folder, a private key or a database dump, and the server answered 200 or 206.',
    falsePositives:
      'A site that returns its normal page with status 200 for any unknown address. The bytes sent will then match that page.',
    check:
      'Look at the path, the status and the bytes sent. Find out whether such a file really exists where the web server can reach it.',
    escalate:
      'Always, until you have shown the answer held no file content. If it did, replace every password and key in that file.',
  },
  'credential-attack-succeeded': {
    watcher: 'log',
    title: 'A sign-in worked right after an attack',
    meaning:
      'One address failed to sign in 10 times, or attacked, and then signed in successfully within 15 minutes. Attack text that only sat in a search or query of an answered request does not count.',
    falsePositives:
      'A real user who forgot their password and then remembered it. Many people behind one shared office address.',
    check:
      'Find which account signed in from that address, and what it did afterwards. Ask the owner whether it was them.',
    escalate:
      'When the owner did not do it, or the account is an administrator. Sign the account out everywhere and have the password changed.',
  },
  'login-failure-flood': {
    watcher: 'log',
    title: 'Many failed sign-ins from one address',
    meaning:
      'One address collected 50 refused or rate-limited sign-ins within 15 minutes. Someone is guessing passwords. It is reported once an hour per address.',
    falsePositives:
      'A program of yours that keeps retrying with an old password. A very large office behind one shared address.',
    check:
      'See whether the same address ever signed in successfully, and whether the automatic ban caught it.',
    escalate:
      'When it keeps going after a ban, or a sign-in from that address succeeds. Block the address and check the accounts.',
  },
  'success-after-attack': {
    watcher: 'log',
    title: 'A sensitive request worked right after an attack',
    meaning:
      'An address that attacked in the last 15 minutes (attack text in the path or confirmed, a scanner path, a path sweep or an unusual request) then got a success answer on an admin route, a data export or the sign-in route. A sign-in after attack text is reported as credential-attack-succeeded instead.',
    falsePositives:
      'Many people behind one shared address, one of them scanning. A broken page that asks for many missing files.',
    check:
      'Find which account made the successful request, and what else that address did. Ask the owner whether it was them.',
    escalate:
      'When nobody on your team did it. Sign the account out everywhere, change its password and block the address.',
  },
  'large-response-after-attack': {
    watcher: 'log',
    title: 'A large download after an attack',
    meaning:
      'An API route sent 1 MiB or more to an address that attacked in the last 15 minutes. Data may be leaving.',
    falsePositives:
      'A real user downloading a large file from an address that others use for scanning, or after a search whose text looked like an attack.',
    check:
      'Look at the path and the size. Find which account asked for it and whether that data is theirs.',
    escalate:
      'When the answer held data of other people, or no real user of yours made the request.',
  },
  'path-sweep': {
    watcher: 'log',
    title: 'One address is guessing paths',
    meaning:
      'One address asked for 20 or more different paths that do not exist within 5 minutes. Verified search engine crawlers and missing website build files are not counted.',
    falsePositives:
      'An old page or app version full of broken links. A link checker you run yourself.',
    check: 'Read the sample paths. Random or software-specific names mean scanning.',
    escalate: 'When any other request from that address succeeded on a sensitive route.',
  },
  'slow-scan': {
    watcher: 'log',
    title: 'A slow scan spread over hours',
    meaning:
      'One address asked for 5 or more different known scanner paths within 24 hours, spread over at least an hour, and got none of them. That pace can stay under the automatic ban.',
    falsePositives: 'A security scanner you arranged yourself.',
    check: 'Look at the sample paths and whether the address was ever banned.',
    escalate: 'When it keeps coming back, or any of its requests succeeded. Block the address.',
  },
  'method-anomaly': {
    watcher: 'log',
    title: 'A request that browsers do not send',
    meaning:
      'A request used a method such as TRACE, PROPFIND or CONNECT, or its first line was not valid HTTP, or one address had 3 or more requests in 10 minutes rejected by the web server before it could log them (what was asked is then unknown). The recorded outcome says whether it got anything back, and when nothing came back it is low.',
    falsePositives:
      'A file-sharing client trying WebDAV. A program speaking another protocol to the web port.',
    check: 'Read the outcome first, then see what else the address requested.',
    escalate: 'When the outcome is served, server error or unknown.',
  },
  'self-probe': {
    watcher: 'log',
    title: 'The watchdog tested itself',
    meaning:
      'The harmless test request the watchdog sends to its own web server was seen in the access log. It is not counted as an attack.',
    falsePositives: 'None. It is expected on a schedule.',
    check: 'Nothing. Look closer only if a monitoring gap about the self-test appears.',
    escalate: 'When these stop appearing while the self-test is switched on.',
  },
  'unexpected-admin-access': {
    watcher: 'log',
    title: 'A refused request to an admin page',
    meaning:
      'A request to an administration route was refused. A 403 is reported at once. A 401 is reported when one address collects 10 in 5 minutes with no successful admin request in the last 30 minutes, or at once if the path is disguised or carries attack text.',
    falsePositives:
      'A browser tab left open after the sign-in expired. A staff member opening a page their role does not allow.',
    check:
      'Look at the address, the path and how many requests it made. Check whether it is a known staff member.',
    escalate:
      'When the address is unknown and tries many admin paths, or any admin request from it succeeds.',
  },
  'error-rate-spike': {
    watcher: 'log',
    title: 'A jump in logged errors',
    meaning:
      'One log file recorded at least 10 errors in a minute, and at least 3 times its usual rate over the last 10 minutes.',
    falsePositives: 'A deployment, a restart, or an outside provider being down for a short time.',
    check: 'Open that log file around the time of the alert and read the most common error.',
    escalate:
      'When the errors keep coming after a few minutes, or users report that something is broken.',
  },
  'internal-path-leak': {
    watcher: 'nginx',
    title: 'An internal-only route answered from outside',
    meaning:
      'A request to a route meant only for services talking to each other got an answer other than 404 at the public web server. The block that should hide it did not work.',
    falsePositives:
      'The web server refusing the request with another error code, for example a rate limit, before it reached the hiding rule.',
    check:
      'Look at the status in the alert. Then check the web server configuration still returns 404 for internal routes.',
    escalate:
      'Immediately when the status is a success. Fix the web server rule and review what the route returned.',
  },
  'traffic-spike': {
    watcher: 'nginx',
    title: 'One source is sending a lot of traffic',
    meaning:
      'One address sent at least 600 requests in a minute, and at least 5 times its own usual rate.',
    falsePositives:
      'A search engine crawler, a load test, a monitoring tool or a busy office behind one address.',
    check: 'Look at which pages the address is requesting and what it says it is.',
    escalate:
      'When the site gets slow, or the requests target sign-in, payment or costly features.',
  },
  'error-rate-from-one-source': {
    watcher: 'nginx',
    title: 'Most requests from one source are failing',
    meaning:
      'One address made at least 20 requests in a minute and half or more of them failed (4xx or 5xx).',
    falsePositives:
      'A broken script or old app version retrying. A signed-out browser tab that keeps asking for data.',
    check:
      'Look at the paths it asked for. Random or admin paths mean scanning. One repeated path means a broken client.',
    escalate:
      'When it is clearly scanning and some of its requests succeed, or when the failures are server errors.',
  },
  'traffic-spike-with-high-error-rate': {
    watcher: 'nginx',
    title: 'A flood of mostly failing requests from one source',
    meaning:
      'One address both flooded the site and had half or more of its requests fail. This looks like scanning or password guessing. It is treated more mildly if that address used an admin page successfully in the last 30 minutes.',
    falsePositives: 'A load test, or your own script with a mistake in it.',
    check:
      'Look at the paths and status codes for that address. Check whether any sign-in from it succeeded.',
    escalate:
      'When it continues, slows the site, or any sensitive request from it succeeded. Block the address.',
  },
  'config-drift': {
    watcher: 'nginx',
    title: 'The web server configuration differs from the saved copy',
    meaning:
      'The configuration the web server is running does not match the copy that is supposed to be deployed. This was seen on one check.',
    falsePositives: 'A deployment or reload that was still in progress.',
    check: 'Wait for the next check. If it persists, compare the two files.',
    escalate: 'When it turns into a confirmed drift, or nobody deployed or edited anything.',
  },
  'config-drift-confirmed': {
    watcher: 'nginx',
    title: 'The web server configuration stayed different',
    meaning:
      'The running configuration differed from the saved copy on two or more checks in a row. The server is running something other than what was deployed.',
    falsePositives:
      'A deployment that replaced the file without restarting the web server, so the old file is still in use.',
    check: 'Compare the running file with the saved one and read every difference.',
    escalate:
      'When a difference was not made by your team. Restore the saved file and look for how it was changed.',
  },
  'config-source-unavailable': {
    watcher: 'nginx',
    title: 'The web server configuration could not be read',
    meaning:
      'The watchdog could not read one of the two configuration copies, so it cannot compare them right now.',
    falsePositives:
      'A deployment moving files, or a folder that was never made available to the watchdog.',
    check:
      'The alert says which side is missing. Check that the file exists and the watchdog may read it.',
    escalate:
      'When it lasts more than a few hours, because configuration changes go unnoticed meanwhile.',
  },
  'monitoring-gap': {
    watcher: 'nginx',
    title: 'Part of the monitoring is not working',
    meaning:
      'The watchdog cannot check something it should: it could not open the web server certificate file, or its own test request was not refused and recorded as expected.',
    falsePositives:
      'A deployment or restart in progress. A certificate folder that is not shared with the watchdog, or file permissions that changed on renewal.',
    check:
      'Read the alert text. For the certificate, check that the file exists and the watchdog may read it. For the self-test, check that the web server is up and that its access log is still being written and read.',
    escalate:
      'When it lasts more than a few minutes, because attacks may go unseen meanwhile, or when the website also shows certificate errors.',
  },
};
