import { LimitUnit } from '../../../common/enums';
import { TranslationNote, TranslationReason } from '../../document-translation';
import { NicheNote, NicheReason } from '../../niche-formats';
import { ProjectReason } from '../../project-bundle';
import { VisualCheck } from '../../visuals';

type ReaderTexts = {
  FILE_REASON_KEYS: ReadonlyMap<string, string>;
  FILE_NOTE_CODES: ReadonlySet<string>;
  FILE_LIMIT_UNITS: ReadonlyMap<string, string>;
};

/** What the web app can say about a file, in its 13 languages. */
const APP_TEXTS = new URL(
  '../../../../../claw-frontend/src/constants/file-reason.constants.ts',
  import.meta.url,
).href;

/** Told by the sentence of the error code (switched off, busy, over a limit, damaged, timed out). */
const TOLD_BY_THE_CODE = new Set<string>([
  NicheReason.DISABLED,
  TranslationReason.DISABLED,
  TranslationReason.BUSY,
  TranslationReason.TOO_LARGE,
  TranslationReason.TIMEOUT,
  VisualCheck.SPEC,
  VisualCheck.NODES,
  VisualCheck.EDGES,
  VisualCheck.SERIES,
  VisualCheck.POINTS,
  VisualCheck.LABEL_CHARS,
  VisualCheck.SPEC_BYTES,
  VisualCheck.DATA_BYTES,
  VisualCheck.ROWS,
  VisualCheck.PNG_SIZE,
  VisualCheck.OUTPUT_BYTES,
  VisualCheck.FORMAT_OFF,
  VisualCheck.OUTPUT,
  VisualCheck.RENDER,
]);

describe('every code sent to the reader has a sentence in the app', () => {
  let texts: ReaderTexts;
  beforeAll(async () => {
    texts = (await import(APP_TEXTS)) as ReaderTexts;
  });

  it('for the reasons of a refusal', () => {
    const sent = [NicheReason, TranslationReason, ProjectReason, VisualCheck].flatMap((reasons) =>
      Object.values(reasons),
    );
    const silent = sent.filter(
      (code) => !texts.FILE_REASON_KEYS.has(code) && !TOLD_BY_THE_CODE.has(code),
    );
    expect(silent).toEqual([]);
  });

  it('for the notes beside a finished file', () => {
    const sent = [NicheNote, TranslationNote].flatMap((notes) => Object.values(notes));
    expect(sent.filter((code) => !texts.FILE_NOTE_CODES.has(code))).toEqual([]);
  });

  it('for the unit of a limit', () => {
    // Bytes are shown as a file size.
    const units = Object.values(LimitUnit).filter((unit) => unit !== LimitUnit.BYTES);
    expect(units.filter((unit) => !texts.FILE_LIMIT_UNITS.has(unit))).toEqual([]);
  });
});
