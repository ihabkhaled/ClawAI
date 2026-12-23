import {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileOpType,
} from '@claw/shared-types';

import { engineFor } from '../find-capability.utility';

const all = new Set(Object.values(FileEngineId));
const ask = (
  sources: FileFormat[],
  output: FileFormat,
  patch: Partial<Parameters<typeof engineFor>[0]> = {},
  enabled: ReadonlySet<FileEngineId> = all,
) => engineFor({ action: FileAction.CONVERT, ops: [], ...patch }, sources, output, enabled);

describe('engineFor', () => {
  it('finds the engine of a conversion', () => {
    expect(ask([FileFormat.CSV], FileFormat.JSON)).toBe(FileEngineId.DATA);
    expect(ask([FileFormat.PNG], FileFormat.WEBP)).toBe(FileEngineId.IMAGE);
    expect(ask([FileFormat.MP4], FileFormat.MP3)).toBe(FileEngineId.AUDIO);
  });

  it('honours the engine a caller asks by name', () => {
    expect(ask([FileFormat.PDF], FileFormat.TXT, { engine: FileEngineId.OCR })).toBe(
      FileEngineId.OCR,
    );
  });

  it('tells a switched-off engine from a conversion nobody can do', () => {
    const none = new Set<FileEngineId>();

    expect(ask([FileFormat.CSV], FileFormat.JSON, {}, none)).toMatchObject({
      errorCode: FileErrorCode.ENGINE_UNAVAILABLE,
    });
    expect(ask([FileFormat.CSV], FileFormat.MP3)).toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_FORMAT,
      errorParams: { format: 'mp3' },
    });
    expect(ask([FileFormat.SQL], FileFormat.JSON)).toMatchObject({
      errorCode: FileErrorCode.UNSUPPORTED_SOURCE,
      errorParams: { format: 'sql' },
    });
  });

  it('refuses an operation the engine does not have', () => {
    expect(
      ask([FileFormat.CSV], FileFormat.JSON, { ops: [{ type: FileOpType.PASSWORD }] as never }),
    ).toMatchObject({ ok: false });
  });
});
