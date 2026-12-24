import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FileErrorCode } from '@claw/shared-types';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { convertToPdf } from '../../file-generation/adapters/pdf.adapter';
import { defaultFileRenderLimits } from '../../file-generation/utilities/file-render-limits.utility';
import { VisualFormat } from '../enums/visual.enum';
import { renderInProcess } from '../render/render-process.utility';
import type * as Memory from '../render/resident-memory.utility';
import { residentMb } from '../render/resident-memory.utility';

vi.mock('../render/resident-memory.utility', () => ({ residentMb: vi.fn(() => 0) }));

/** One letter under tens of thousands of accents: Typst needs memory with the square of their number, so it is
 * still working when the first memory check comes (the check itself is faked here). */
const ACCENTS = `a${'\u0301'.repeat(50_000)}`;
const isLinux = process.platform === 'linux';

describe('the render process is the only thing a hostile text can take down', () => {
  const workspace = mkdtempSync(join(tmpdir(), 'claw-render-test-'));
  const run = (source: string, maxProcessMb: number) =>
    renderInProcess(
      { source, formats: [VisualFormat.PDF], pngScale: 1, workspace, fontDirectories: [] },
      { timeoutMs: 60_000, memoryMb: 256, maxProcessMb },
    );

  afterEach(() => {
    vi.mocked(residentMb).mockReset().mockReturnValue(0);
    rmSync(workspace, { recursive: true, force: true });
  });

  it('stops a render that holds more memory than allowed', async () => {
    vi.mocked(residentMb).mockReturnValue(1025);
    await expect(run(`#"${ACCENTS}"`, 1024)).rejects.toMatchObject({
      code: FileErrorCode.CONVERSION_FAILED,
    });
    expect(vi.mocked(residentMb).mock.calls[0]?.[0]).toBeGreaterThan(0);
  });

  it('makes a PDF outside this process, within the limits an admin set', async () => {
    const limits = { ...defaultFileRenderLimits(), pdfMaxProcessMb: 300 };
    vi.mocked(residentMb).mockReturnValue(301);
    await expect(convertToPdf(ACCENTS, null, limits)).rejects.toMatchObject({
      code: FileErrorCode.CONVERSION_FAILED,
    });
    vi.mocked(residentMb).mockReturnValue(0);
    const slow = { ...limits, pdfTimeoutMs: 1 };
    await expect(convertToPdf('hello', null, slow)).rejects.toMatchObject({
      code: FileErrorCode.TIMEOUT,
    });
    await expect(convertToPdf('hello', null, limits, AbortSignal.abort())).rejects.toMatchObject({
      code: FileErrorCode.CONVERSION_FAILED,
    });
    expect((await convertToPdf('hello', null, limits)).subarray(0, 5).toString()).toBe('%PDF-');
  });

  it.runIf(isLinux)('measures the memory of a process', async () => {
    const real = await vi.importActual<typeof Memory>('../render/resident-memory.utility');
    expect(real.residentMb(process.pid)).toBeGreaterThan(20);
    expect(real.residentMb(undefined)).toBe(0);
  });
});
