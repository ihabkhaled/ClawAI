import { randomBytes } from 'node:crypto';
import { rm, writeFile } from 'node:fs/promises';

import { FileErrorCode, type FileOp, FileOpType, type FilePasswordMode } from '@claw/shared-types';

import { ExternalTool } from '../../core/enums/external-tool.enum';
import { ToolStatus } from '../../core/enums/tool-status.enum';
import type { ToolResult } from '../../core/types/process.types';
import { fail, refuse } from './pdf-failure';
import { PdfReason } from './pdf-reason.enum';
import { nextPath, qpdf, run } from './pdf-tool.utility';
import {
  MAX_PASSWORD_BYTES,
  OWNER_PASSWORD_BYTES,
  QPDF_NEEDS_PASSWORD,
  QPDF_OPENS_WITH_EMPTY_PASSWORD,
  QPDF_OWNER_PASSWORD_LINE,
  QPDF_RESTRICTION_PATTERN,
} from './pdf.constants';
import type { PdfSession } from './pdf.types';

/** The password of the given mode, or null when the job has no such op. */
export function passwordFor(
  session: PdfSession,
  ops: readonly FileOp[],
  mode: FilePasswordMode,
): string | null {
  const op = ops.find((item) => item.type === FileOpType.PASSWORD && item.mode === mode);
  if (op?.type !== FileOpType.PASSWORD) {
    return null;
  }
  const secret = session.job.secrets?.get(op.passwordRef);
  if (secret === undefined || secret === '') {
    fail(FileErrorCode.PASSWORD_REQUIRED);
  }
  if (/\p{Cc}/u.test(secret) || Buffer.byteLength(secret) > MAX_PASSWORD_BYTES) {
    refuse(PdfReason.PASSWORD_UNUSABLE, { limit: MAX_PASSWORD_BYTES });
  }
  return secret;
}

/** A secret lives in a 0600 file for exactly one program run; it is never a command-line value. */
async function withSecretFile<T>(
  session: PdfSession,
  content: string,
  use: (file: string) => Promise<T>,
): Promise<T> {
  const file = nextPath(session, session.tmpDir, 'secret');
  await writeFile(file, content, { mode: 0o600 });
  try {
    return await use(file);
  } finally {
    await rm(file, { force: true });
  }
}

/**
 * Restrictions the owner of a document set are not ours to drop. A file that forbids something needs
 * the owner password, whether it opens freely or with the password readers were given.
 */
async function checkRestrictions(
  session: PdfSession,
  input: string,
  password: string | null,
): Promise<void> {
  const show = (extra: readonly string[]): Promise<string> =>
    qpdf(session, [...extra, '--show-encryption', input]);
  const report =
    password === null
      ? await show([])
      : await withSecretFile(session, password, (file) => show([`--password-file=${file}`]));
  if (!report.includes(QPDF_OWNER_PASSWORD_LINE) && QPDF_RESTRICTION_PATTERN.test(report)) {
    fail(FileErrorCode.PROTECTED_CONTENT);
  }
}

/**
 * The first read of every input: opens it with the user's own password when it has one (never a
 * guess), and writes a plain, repaired copy that everything later works on.
 */
export async function openInput(
  session: PdfSession,
  input: string,
  password: string | null,
): Promise<string> {
  const probe = await run(session, ExternalTool.QPDF, ['--requires-password', input]);
  const needsPassword = probe.exitCode === QPDF_NEEDS_PASSWORD;
  if (needsPassword && password === null) {
    fail(FileErrorCode.PASSWORD_REQUIRED);
  }
  if (probe.exitCode === QPDF_OPENS_WITH_EMPTY_PASSWORD) {
    await checkRestrictions(session, input, password);
  }
  const output = nextPath(session, session.tmpDir, 'pdf');
  const decrypt = (extra: readonly string[]): Promise<ToolResult> =>
    run(session, ExternalTool.QPDF, [
      '--warning-exit-0',
      ...extra,
      '--decrypt',
      '--object-streams=disable',
      input,
      output,
    ]);
  const result = needsPassword
    ? await withSecretFile(session, password ?? '', (file) => decrypt([`--password-file=${file}`]))
    : await decrypt([]);
  if (result.status !== ToolStatus.OK) {
    fail(needsPassword ? FileErrorCode.WRONG_PASSWORD : FileErrorCode.SOURCE_CORRUPT);
  }
  if (needsPassword) {
    // Only now is the password known to be right, so a wrong one is never called a restriction.
    await checkRestrictions(session, input, password);
  }
  return output;
}

/** AES-256 with the user's password; the qpdf job file keeps it out of the argument list. */
export async function encryptPdf(
  session: PdfSession,
  input: string,
  output: string,
  password: string,
): Promise<void> {
  const jobFile = JSON.stringify({
    inputFile: input,
    outputFile: output,
    encrypt: {
      userPassword: password,
      ownerPassword: randomBytes(OWNER_PASSWORD_BYTES).toString('hex'),
      '256bit': {},
    },
  });
  await withSecretFile(session, jobFile, (file) => qpdf(session, [`--job-json-file=${file}`]));
}

/** The output must ask for a password and open with the one given. */
export async function verifyEncrypted(
  session: PdfSession,
  output: string,
  password: string,
  pages: number,
): Promise<void> {
  const probe = await run(session, ExternalTool.QPDF, ['--requires-password', output]);
  const counted = await withSecretFile(session, password, (file) =>
    qpdf(session, [`--password-file=${file}`, '--show-npages', output]),
  );
  if (probe.exitCode !== QPDF_NEEDS_PASSWORD || Number(counted.trim()) !== pages) {
    fail(FileErrorCode.VERIFY_FAILED, { check: 'password' });
  }
}
