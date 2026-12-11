import { logger } from '../../shared/logger';
import {
  EXPOSURE_CATEGORIES,
  EXPOSURE_FILES,
  EXPOSURE_HEADERS,
  EXPOSURE_MAX_REDIRECTS,
  EXPOSURE_PORTS,
} from './exposure.constants';
import type {
  ExposureCategory,
  ExposureIssue,
  ExposureProbes,
  ExposureReport,
  ExposureResponse,
  ExposureTlsFacts,
} from './exposure.types';

interface PartResult {
  issues: ExposureIssue[];
  inconclusive: ExposureCategory[];
}

const NOTHING: PartResult = { issues: [], inconclusive: [] };

function unreachable(hostname: string, port: number): ExposureIssue {
  return {
    id: `unreachable:${port}`,
    kind: 'exposure-unreachable',
    category: 'ports',
    severity: 'suspicious',
    subject: String(port),
    summary: `${hostname} does not answer on port ${port} from outside`,
  };
}

function openPortIssues(hostname: string, open: readonly number[]): ExposureIssue[] {
  return EXPOSURE_PORTS.filter((entry) => !entry.expected && open.includes(entry.port)).map(
    (entry) => ({
      id: `port:${entry.port}`,
      kind: 'exposure-port-open',
      category: 'ports',
      severity: entry.critical ? 'confirmed-threat' : 'suspicious',
      subject: String(entry.port),
      summary: `Port ${entry.port} (${entry.service}) on ${hostname} is open to the internet`,
    }),
  );
}

function tlsIssue(hostname: string, subject: string, summary: string): ExposureIssue {
  return {
    id: `tls:${subject}`,
    kind: 'exposure-tls',
    category: 'tls',
    severity: 'suspicious',
    subject,
    summary: `${hostname} ${summary}`,
  };
}

async function checkTls(
  hostname: string,
  facts: ExposureTlsFacts,
  probes: ExposureProbes,
): Promise<ExposureIssue[]> {
  if (facts.error !== null) {
    return [
      tlsIssue(hostname, 'certificate', `presents a certificate that is refused (${facts.error})`),
    ];
  }
  return (await probes.acceptsLegacyTls(hostname))
    ? [tlsIssue(hostname, 'legacy-protocol', 'still accepts TLS 1.0 or 1.1')]
    : [];
}

/** The front page, following redirects only while they stay on the same host over HTTPS. */
async function frontPage(hostname: string, probes: ExposureProbes): Promise<ExposureResponse> {
  let path = '/';
  let response = await probes.get(hostname, path);
  for (let hop = 0; hop < EXPOSURE_MAX_REDIRECTS; hop += 1) {
    const location = response.headers['location'];
    if (response.status < 300 || response.status >= 400 || !location) return response;
    const next = new URL(location, `https://${hostname}${path}`);
    if (next.protocol !== 'https:' || next.hostname !== hostname || next.port !== '') {
      return response;
    }
    path = `${next.pathname}${next.search}`;
    response = await probes.get(hostname, path);
  }
  return response;
}

function headerPresent(headers: Readonly<Record<string, string>>, name: string): boolean {
  const values = new Map(Object.entries(headers));
  if ((values.get(name) ?? '').trim() !== '') return true;
  // A frame-ancestors rule does the job of X-Frame-Options.
  return (
    name === 'x-frame-options' &&
    (values.get('content-security-policy') ?? '').includes('frame-ancestors')
  );
}

async function checkHeaders(hostname: string, probes: ExposureProbes): Promise<PartResult> {
  const response = await frontPage(hostname, probes);
  // An error page says nothing about what real pages send.
  if (response.status === 0 || response.status >= 400) {
    return { issues: [], inconclusive: ['headers'] };
  }
  return {
    inconclusive: [],
    issues: EXPOSURE_HEADERS.filter((name) => !headerPresent(response.headers, name)).map(
      (name) => ({
        id: `header:${name}`,
        kind: 'exposure-header',
        category: 'headers',
        severity: 'suspicious',
        subject: name,
        summary: `${hostname} no longer sends the ${name} security header`,
      }),
    ),
  };
}

async function checkFiles(hostname: string, probes: ExposureProbes): Promise<PartResult> {
  const issues: ExposureIssue[] = [];
  // One at a time: this is a look, not a load test.
  for (const file of EXPOSURE_FILES) {
    const response = await probes.get(hostname, file.path);
    if (response.status !== 200 || !file.looksReal.test(response.body)) continue;
    issues.push({
      id: `file:${file.path}`,
      kind: 'exposure-file',
      category: 'files',
      severity: 'confirmed-threat',
      subject: file.path,
      summary: `${hostname} serves the private file ${file.path} to anyone`,
    });
  }
  return { issues, inconclusive: [] };
}

async function attempt(
  category: ExposureCategory,
  run: () => Promise<PartResult>,
): Promise<PartResult> {
  try {
    return await run();
  } catch (error) {
    logger.warn(
      { category, error: error instanceof Error ? error.message : String(error) },
      'exposure check: part could not be completed',
    );
    return { issues: [], inconclusive: [category] };
  }
}

/** One look at our own public host. Never throws. */
export async function runExposureCheck(
  hostname: string,
  probes: ExposureProbes,
  now: Date,
): Promise<ExposureReport> {
  const open = (
    await Promise.all(
      EXPOSURE_PORTS.map(async ({ port }) =>
        (await probes.isPortOpen(hostname, port).catch(() => false)) ? port : null,
      ),
    )
  ).filter((port): port is number => port !== null);
  const base = { hostname, checkedAt: now.toISOString(), openPorts: open };

  // Neither web port answers: the host (or our own network) is down, so nothing else can be judged.
  if (!open.includes(80) && !open.includes(443)) {
    return {
      ...base,
      tls: null,
      issues: [unreachable(hostname, 443)],
      inconclusive: [...EXPOSURE_CATEGORIES],
    };
  }

  const portIssues = [
    ...openPortIssues(hostname, open),
    ...[80, 443].filter((port) => !open.includes(port)).map((port) => unreachable(hostname, port)),
  ];
  if (!open.includes(443)) {
    return { ...base, tls: null, issues: portIssues, inconclusive: ['tls', 'headers', 'files'] };
  }

  let tls: ExposureTlsFacts | null = null;
  const tlsPart = await attempt('tls', async () => {
    tls = await probes.handshake(hostname);
    return { ...NOTHING, issues: await checkTls(hostname, tls, probes) };
  });
  const headerPart = await attempt('headers', () => checkHeaders(hostname, probes));
  const filePart = await attempt('files', () => checkFiles(hostname, probes));
  const parts = [tlsPart, headerPart, filePart];
  return {
    ...base,
    tls,
    issues: [...portIssues, ...parts.flatMap((part) => part.issues)],
    inconclusive: parts.flatMap((part) => part.inconclusive),
  };
}
