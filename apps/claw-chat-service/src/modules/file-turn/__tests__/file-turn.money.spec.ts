import { FileAction, FileErrorCode, FileFormat, FileOpType } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { FILE_TURN_REPLIES } from '../constants/file-turn-replies.constants';
import { OPS } from './support/file-matrix';
import {
  buildHarness,
  file,
  type Harness,
  type HarnessOptions,
  jobOf,
  reading,
  WRITER,
} from './support/file-turn.harness';

/** What a file turn takes from the allowance, and what it gives back (reservation contract). */
const pages = file('up-1', 'deal.pdf');
const picture = file('up-1', 'deal.jpg');

const refused = (errorCode: FileErrorCode) => [
  { format: FileFormat.PDF, ok: false as const, errorCode },
];
const made = (fileId: string) => [
  {
    format: FileFormat.PDF,
    ok: true as const,
    outputs: [
      { ...file(fileId, `${fileId}.pdf`), format: FileFormat.PDF, mimeType: 'application/pdf' },
    ],
    lossNotes: [],
    missed: [],
  },
];

const lockedPdf = async (options: HarnessOptions): Promise<Harness> => {
  const harness = buildHarness([picture], options);
  await harness.send(
    'as pdf, locked with the password: Made-Up-77',
    reading({
      action: FileAction.CONVERT,
      sources: ['ATT1'],
      outputFormats: ['pdf'],
      ops: [OPS[FileOpType.PASSWORD]],
    }),
    { fileIds: ['up-1'] },
  );
  return harness;
};

describe('the one slot of a file made in several steps', () => {
  // Work that never started is not one of the user's failed files of the hour.
  it.each([
    [FileErrorCode.BUSY, [{ reason: 'BUSY' }]],
    [FileErrorCode.ENGINE_UNAVAILABLE, [{ reason: 'BUSY' }]],
    [FileErrorCode.VERIFY_FAILED, []],
  ])(
    'comes back when the last step is refused with %s, by a service that may never have used it',
    async (code, details) => {
      const harness = await lockedPdf({ jobs: [made('step-1'), refused(code)] });

      expect(jobOf(harness, 1)).toMatchObject({ reservation: { holdId: 'slot-1' } });
      expect(harness.settleFeature.mock.calls).toEqual([['slot-1', 'RELEASE', ...details]]);
    },
  );

  it('names its last job, so a repeat finds the file a restart lost', async () => {
    const first = await lockedPdf({});
    expect(jobOf(first, 1)?.reservation.operationIndex).toBe(0);
    expect(jobOf(first, 0)?.reservation.operationIndex).not.toBe(0);

    const [kept] = made('locked-1');
    const again = await lockedPdf({
      existing: 'CONSUMED',
      ...(kept === undefined ? {} : { finishedEarlier: kept }),
    });

    expect(again.transform).not.toHaveBeenCalled();
    expect(again.settleFeature).not.toHaveBeenCalled();
    expect(again.rows.at(-1)?.metadata).toMatchObject({ deliveredFileIds: ['locked-1'] });
  });

  it('says it could not be finished when nothing is kept of it', async () => {
    const harness = await lockedPdf({ existing: 'CONSUMED' });

    expect(harness.transform).not.toHaveBeenCalled();
    expect(harness.rows.at(-1)?.content).toBe(FILE_TURN_REPLIES.en.notFinished);
  });

  it('stays with the converter once the file exists', async () => {
    const harness = await lockedPdf({});

    expect(harness.settleFeature).not.toHaveBeenCalled();
  });
});

describe('a translation is paid to the model that does it', () => {
  const translate = async (options: HarnessOptions): Promise<Harness> => {
    const harness = buildHarness([file('up-1', 'deal.docx')], options);
    await harness.send(
      'in german please',
      reading({
        action: FileAction.EDIT,
        sources: ['ATT1'],
        outputFormats: ['docx'],
        ops: [OPS[FileOpType.TRANSLATE]],
      }),
      { fileIds: ['up-1'] },
    );
    return harness;
  };

  it('names the real provider and model', async () => {
    const harness = await translate({});

    expect(harness.generate.mock.calls.at(0)?.at(0)).toMatchObject({
      kind: 'TRANSLATION',
      provider: WRITER.provider,
      model: WRITER.model,
      reservationId: 'slot-1',
      reservationFeature: 'FILE_TRANSFORM',
    });
  });

  it('takes no slot when there is no model for it', async () => {
    const harness = await translate({ writer: null });

    expect(harness.generate).not.toHaveBeenCalled();
    expect(harness.reserveFeature).not.toHaveBeenCalled();
  });
});

describe('the slot numbers of a turn', () => {
  it('a scan read a second time takes new numbers, one per format', async () => {
    const scan = [FileFormat.DOCX, FileFormat.TXT].map((format) => ({
      format,
      ok: false as const,
      errorCode: FileErrorCode.SOURCE_CORRUPT,
      errorParams: { reason: 'no_text_layer' },
    }));
    const harness = buildHarness([pages], { jobs: [scan] });
    await harness.send(
      'word and text',
      reading({ action: FileAction.CONVERT, sources: ['ATT1'], outputFormats: ['docx', 'txt'] }),
      { fileIds: ['up-1'] },
    );

    const numbers = harness.transform.mock.calls.flatMap(([job]) =>
      job.outputFormats.map((_, index) => job.reservation.operationIndex + index),
    );
    expect(harness.transform.mock.calls.length).toBeGreaterThan(1);
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});
