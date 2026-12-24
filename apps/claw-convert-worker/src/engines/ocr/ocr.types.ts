import type { ocrSettings, SettingValuesOf } from '@claw/shared-convert';
import type { FileFormat, FileJob, FileJobInput } from '@claw/shared-types';

import type { runTool } from '../../core/process/run-tool.utility';
import type { OcrScript } from './ocr.enum';

export type OcrSettingValues = SettingValuesOf<typeof ocrSettings> & {
  /** tesseract language codes that are switched on. */
  languages: ReadonlySet<string>;
};

export type OcrContext = {
  job: FileJob;
  settings: OcrSettingValues;
  run: typeof runTool;
  /** Epoch ms after which no further tool is started. */
  deadline: number;
};

/** One byte of gray for every pixel. */
export type OcrGrayPicture = { data: Buffer; width: number; height: number };

/** Edges in pixels; `right` and `bottom` are the first ones outside. */
export type OcrBox = { left: number; right: number; top: number; bottom: number };

/** Dark pixels side by side in one row of a picture. */
export type OcrInkRun = { left: number; right: number; id: number };

export type OcrInkRow = { centre: number; pieces: OcrBox[] };

/** A stretch of ink that is read as one: a cell of a table. */
export type OcrTextLine = OcrBox & {
  /** The height its digits stand around, and how high they are. */
  centre: number;
  size: number;
};

/** Numbers in rows, columns and channels, the channels one after the other. */
export type OcrSignal = { data: Float32Array; channels: number; height: number; width: number };

/** One step of the digit reader: its sizes, then what it has learnt. */
export type OcrDigitLayerShape = {
  outputs: number;
  high: number;
  wide: number;
  pad: number;
  /** Of a patch this large the strongest goes on; 0 leaves the signal as it is. */
  poolHigh: number;
  poolWide: number;
  /** Adds what it finds in the whole line to every place. */
  isContext?: true;
};

export type OcrDigitLayer = OcrDigitLayerShape & {
  weights: Float32Array;
  biases: readonly number[];
};

export type OcrDigitNet = readonly OcrDigitLayer[];

/** One of DIGIT_TOKENS on a line; `share` tells it from the others that mean the same. */
export type OcrDigitToken = { text: string; share: number; left: number; right: number };

/** Left to right as printed. `confidence`, `left` and `right` go from 0 to 1. */
export type OcrDigitReading = { tokens: OcrDigitToken[]; confidence: number };

export type OcrReadLine = { line: OcrTextLine; reading: OcrDigitReading };

/** `isClear`: what its marks mean is beyond doubt. */
export type OcrSpelledNumber = { text: string; isClear: boolean };

/** Read numbers, and places with digits that could not be read as one. */
export type OcrPageNumbers = { numbers: readonly OcrWord[]; unsure: readonly OcrBox[] };

/** From which percentage on a number is sure, and how long (epoch ms) numbers may be read. */
export type OcrNumberOptions = { sureFrom: number; until: number };

/** `canCorrect`: the text is still ours to write; in a searchable PDF it is not. */
export type OcrCheckOptions = OcrNumberOptions & { canCorrect: boolean };

export type OcrFoundToken = { meaning: number; shares: Float32Array; from: number; to: number };

/** A picture in small square patches; what light does is slower than what ink does. */
export type OcrPictureCells = {
  columns: number;
  rows: number;
  mean: Uint8Array;
  /** 1 where the whole patch has one tone: no letter and no border runs through it. */
  flat: Uint8Array;
};

/** How to walk a picture in one direction: steps along a line, and from one line to the next. */
export type OcrAxis = {
  lines: number;
  length: number;
  minRun: number;
  along: number;
  across: number;
};

export type OcrWord = {
  left: number;
  top: number;
  width: number;
  height: number;
  confidence: number;
  text: string;
  /** A number that may be misread, however sure the reading was. */
  isDoubtful?: boolean;
};

/** A language of the same script as another one that needs its own data alone. */
export type OcrNeighbour = {
  name: string;
  language: string;
  isCertain: boolean;
  /** Only the cells of a table are read again; running text gains nothing. */
  isForTables: boolean;
  matches: (text: string) => boolean;
};

export type OcrScriptGuess = { script: string; confidence: number; rotate: number };

export type OcrPageResult = {
  /** 1-based position in the combined document. */
  page: number;
  /** null when the page had its own text layer and nothing was recognised. */
  confidence: number | null;
  text: string;
  words: readonly OcrWord[];
  /** Path of the one-page searchable PDF, when one was asked for. */
  pdfPath?: string;
  script?: OcrScript;
  /** The language data the page was read with. */
  languages?: readonly string[];
};

export type OcrReading = Omit<OcrPageResult, 'page' | 'confidence'> & { confidence: number };

export type OcrPageRequest = {
  page: number;
  /** Output path prefix inside the scratch directory. */
  base: string;
  withPdf: boolean;
  previous?: OcrScript;
};

export type OcrPassOptions = {
  base: string;
  withPdf: boolean;
  maxMs: number;
  /** Instead of every language of the script. */
  languages?: readonly string[];
};

/** A page not yet read: where it comes from. */
export type OcrPlannedPage = {
  input: FileJobInput;
  file: string;
  page: number;
  /** The page holds no picture, so its own text layer is enough. */
  hasText: boolean;
};

export type OcrTableCell = { text: string; confidence: number; isDoubtful: boolean };

export type OcrUncertainCell = OcrTableCell & { place: string };

export type OcrTable = {
  rows: readonly (readonly (OcrTableCell | null)[])[];
  rightToLeft: boolean;
  /** false when the page holds no table and its lines were kept as one column. */
  isTable: boolean;
};

export type OcrSpan = { left: number; right: number };

export type OcrSegment = OcrSpan & { words: OcrWord[] };

export type OcrWriteRequest = {
  context: OcrContext;
  format: FileFormat;
  pages: readonly OcrPageResult[];
  /** One for every page, when the output is a table. */
  tables: readonly OcrTable[];
  name: string;
};
