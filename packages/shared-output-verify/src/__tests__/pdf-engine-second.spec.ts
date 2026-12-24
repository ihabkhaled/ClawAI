// pdf.js keeps its engine under `globalThis.pdfjsWorker` and takes whatever it finds there, for good.
// Here another version loaded before ours. One order per file: an engine is chosen once per process.
import { FileFormat } from '@claw/shared-types';

import { OutputOrigin } from '../output-origin.enum';
import { verifyOutput } from '../verify-output';
import { pdfOf } from './fixtures';

it('does not take the engine of another pdf.js, and gives it back', async () => {
  const setup = (): never => {
    throw new Error('The API version does not match the Worker version');
  };
  const other = { WorkerMessageHandler: { setup } };
  Reflect.set(globalThis, 'pdfjsWorker', other);

  const expected = { format: FileFormat.PDF, origin: OutputOrigin.CONVERT };
  const pdf = await pdfOf('Hello');
  // Two at once: the first use is the one that settles the engine.
  const verdicts = await Promise.all([verifyOutput(pdf, expected), verifyOutput(pdf, expected)]);

  expect(verdicts.map(({ ok }) => ok)).toEqual([true, true]);
  expect(Reflect.get(globalThis, 'pdfjsWorker')).toBe(other);
});
