import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { VulnFinding, VulnScanner } from './types.js';

const execFileAsync = promisify(execFile);
const MAX_BUFFER_BYTES = 8 * 1024 * 1024;

function criticalOrHigh(word: string): 'critical' | 'high' | undefined {
  const lowered = word.toLowerCase();
  return lowered === 'critical' || lowered === 'high' ? lowered : undefined;
}

interface NpmAuditVia {
  severity?: string;
  title?: string;
  url?: string;
}

interface NpmAuditReport {
  vulnerabilities?: Record<string, { severity: string; via: Array<string | NpmAuditVia> }>;
}

/**
 * Parses `npm audit --json` output (report version 2, the same shape
 * `tools/security/npm-audit.mjs` already parses at the repo root) into
 * normalized critical/high findings for one service.
 */
export function findingsFromNpmAudit(json: unknown, service: string): VulnFinding[] {
  const report = json as NpmAuditReport;
  const findings: VulnFinding[] = [];
  for (const [packageName, vulnerability] of Object.entries(report.vulnerabilities ?? {})) {
    const severity = criticalOrHigh(vulnerability.severity);
    if (!severity) continue;
    const direct = vulnerability.via.find((via): via is NpmAuditVia => typeof via !== 'string');
    const advisoryId = direct?.url ?? `${packageName}:${vulnerability.severity}`;
    findings.push({
      key: `${advisoryId}:${packageName}`,
      advisoryId,
      packageName,
      severity,
      summary: direct?.title ?? `${packageName} has a ${severity} advisory`,
      service,
    });
  }
  return findings;
}

interface OsvVulnerability {
  id: string;
  database_specific?: { severity?: unknown };
}
interface OsvGroup {
  ids: string[];
  max_severity?: unknown;
}
interface OsvPackageEntry {
  package: { name: string };
  vulnerabilities?: OsvVulnerability[];
  groups?: OsvGroup[];
}
interface OsvReport {
  results?: Array<{ packages?: OsvPackageEntry[] }>;
}

/**
 * OSV's `max_severity`/`database_specific.severity` is usually a numeric
 * CVSS score (sometimes as a string, e.g. `"8.5"`), occasionally a severity
 * word (e.g. `"CRITICAL"`) for a database that has no CVSS score. Both are
 * handled; a score wins when the value parses as a number.
 */
function parsedScore(raw: unknown): number {
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') return Number.parseFloat(raw);
  return Number.NaN;
}

function osvSeverity(vuln: OsvVulnerability, groups: OsvGroup[]): 'critical' | 'high' | undefined {
  const group = groups.find((candidate) => candidate.ids.includes(vuln.id));
  const raw = group?.max_severity ?? vuln.database_specific?.severity;
  const score = parsedScore(raw);
  if (Number.isFinite(score)) {
    if (score >= 9) return 'critical';
    if (score >= 7) return 'high';
    return undefined;
  }
  return typeof raw === 'string' ? criticalOrHigh(raw) : undefined;
}

/** Parses `osv-scanner --format json` output into normalized critical/high findings for one service. */
export function findingsFromOsvScanner(json: unknown, service: string): VulnFinding[] {
  const report = json as OsvReport;
  const findings: VulnFinding[] = [];
  for (const result of report.results ?? []) {
    for (const entry of result.packages ?? []) {
      for (const vuln of entry.vulnerabilities ?? []) {
        const severity = osvSeverity(vuln, entry.groups ?? []);
        if (!severity) continue;
        findings.push({
          key: `${vuln.id}:${entry.package.name}`,
          advisoryId: vuln.id,
          packageName: entry.package.name,
          severity,
          summary: `${entry.package.name} has a ${severity} advisory (${vuln.id})`,
          service,
        });
      }
    }
  }
  return findings;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** Every auditor this watcher can shell out to exits non-zero whenever it finds something, so stdout being valid JSON is what decides success, not the exit code. */
async function runAndCaptureStdout(
  executable: string,
  args: string[],
  cwd: string,
): Promise<string> {
  try {
    const { stdout } = await execFileAsync(executable, args, { cwd, maxBuffer: MAX_BUFFER_BYTES });
    return stdout;
  } catch (error) {
    const stdout = (error as { stdout?: string }).stdout;
    if (typeof stdout === 'string' && stdout.trim().startsWith('{')) return stdout;
    throw error;
  }
}

/**
 * Runs `osv-scanner --format json --recursive .`, the tool this repo's own
 * `apps/claw-coding-agent` dependency-audit tool prefers because it reads
 * every lockfile ecosystem in one pass (see
 * `apps/claw-coding-agent/src/core/dependency-audit.constants.ts`).
 */
export class OsvScannerVulnScanner implements VulnScanner {
  readonly name = 'osv-scanner';

  constructor(
    private readonly cwd: string,
    private readonly service: string,
  ) {}

  async scan(): Promise<VulnFinding[]> {
    const stdout = await runAndCaptureStdout(
      'osv-scanner',
      ['--format', 'json', '--recursive', '.'],
      this.cwd,
    );
    const json = parseJson(stdout);
    return json === undefined ? [] : findingsFromOsvScanner(json, this.service);
  }
}

/**
 * Runs `npm audit --omit=dev --json`, the same invocation the repo's own
 * `tools/security/npm-audit.mjs` CI gate uses, scoped to production
 * dependencies.
 */
export class NpmAuditVulnScanner implements VulnScanner {
  readonly name = 'npm-audit';

  constructor(
    private readonly cwd: string,
    private readonly service: string,
  ) {}

  async scan(): Promise<VulnFinding[]> {
    const stdout = await runAndCaptureStdout('npm', ['audit', '--omit=dev', '--json'], this.cwd);
    const json = parseJson(stdout);
    return json === undefined ? [] : findingsFromNpmAudit(json, this.service);
  }
}

async function isExecutableAvailable(executable: string, args: string[]): Promise<boolean> {
  try {
    await execFileAsync(executable, args);
    return true;
  } catch {
    return false;
  }
}

/**
 * Picks whichever scanner this repo already uses and has installed:
 * `osv-scanner` first (reads every lockfile ecosystem at once), falling
 * back to `npm audit` when it isn't on PATH.
 */
export async function createVulnScanner(cwd: string, service: string): Promise<VulnScanner> {
  if (await isExecutableAvailable('osv-scanner', ['--version'])) {
    return new OsvScannerVulnScanner(cwd, service);
  }
  // The production image ships no npm (ADR-246): spawning it would reject on every pass.
  if (await isExecutableAvailable('npm', ['--version'])) {
    return new NpmAuditVulnScanner(cwd, service);
  }
  return new UnavailableVulnScanner();
}

/** Used when no auditor is installed: reports nothing instead of failing every scan. */
export class UnavailableVulnScanner implements VulnScanner {
  readonly name = 'unavailable';

  async scan(): Promise<VulnFinding[]> {
    return [];
  }
}
