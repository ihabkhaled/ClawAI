// The other order: our PDF check runs first, and another pdf.js version loads later in the process.
import { FileFormat } from '@claw/shared-types';

import { OutputOrigin } from '../output-origin.enum';
import { verifyOutput } from '../verify-output';
import { pdfOf } from './fixtures';

it('leaves no engine behind for a pdf.js that loads later', async () => {
  const expected = { format: FileFormat.PDF, origin: OutputOrigin.CONVERT };
  expect(await verifyOutput(await pdfOf('Hello'), expected)).toMatchObject({ ok: true });
  expect(Reflect.get(globalThis, 'pdfjsWorker')).toBeUndefined();
});
