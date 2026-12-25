import type { FileErrorCode, FileFormat } from '@claw/shared-types';

import type {
  TextEncodingLabel,
  TranslationNote,
  TranslationReason,
  XmlTokenKind,
} from '../enums/document-translation.enums';
import type { documentTranslationSettings } from '../settings/document-translation.settings';

type Definitions = (typeof documentTranslationSettings)['settings'];

export type TranslationSettingValues = {
  [K in keyof Definitions]: Definitions[K]['default'] extends boolean ? boolean : number;
};

export type WireSegment = { id: string; text: string };

export type TranslationWriter = { provider: string; model: string };

export type TranslationModelRequest = {
  userId: string;
  requestId: string;
  targetLanguage: string;
  /** The model the caller picked for this job. */
  writer?: TranslationWriter | undefined;
  /** Untrusted document text: the adapter passes it as data, never as instructions. */
  segments: readonly WireSegment[];
  signal: AbortSignal;
};

export type TranslationUsage = {
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
  /** Credit holds that already recorded this usage; auth-service then writes no second usage row for it. */
  settledReservationIds?: readonly string[] | undefined;
};

export type TranslationModelResponse = { segments: readonly WireSegment[] } & TranslationUsage;

/** Implemented by the host. It routes to a model and must NOT meter the call itself. */
export type TranslationModelPort = {
  translate(request: TranslationModelRequest): Promise<TranslationModelResponse>;
};

export type TokenFinalize = TranslationUsage & {
  userId: string;
  estimatedTokens: number;
  /** The reservation this settles, as `reserve` answered it. */
  reservationId?: string | undefined;
};

export type TokenReservation = {
  ok: boolean;
  /** A refusal for the month's usage limit, not the tokens. An older auth-service never sends it. */
  providerCostReached?: boolean | undefined;
  /** Set when auth-service keeps the reservation under the caller's id and settles it once. */
  reservationId?: string | undefined;
  /** What was really taken: 0 for an administrator. */
  estimate?: number | undefined;
};

/** `settled: false`: somebody else settled this reservation before. An older auth-service answers nothing. */
export type TokenSettlement = { settled?: boolean } | undefined;

/** `holdId` is the request's id: it names the reservation, so it is taken once and settled once. */
export type TranslationTokenMeterPort = {
  reserve(userId: string, estimatedTokens: number, holdId: string): Promise<TokenReservation>;
  finalize(usage: TokenFinalize, holdId: string): Promise<TokenSettlement>;
  release(
    userId: string,
    estimatedTokens: number,
    holdId: string,
    reservationId?: string,
  ): Promise<TokenSettlement>;
};

export type TranslationRequest = {
  /** Already virus-scanned and owner-checked by the host. */
  bytes: Buffer;
  /** From the scanned bytes, never from the file name. */
  format: FileFormat;
  targetLanguage: string;
  userId: string;
  requestId: string;
  writer?: TranslationWriter;
  signal?: AbortSignal;
};

export type TranslationReport = {
  segments: number;
  translated: number;
  /** No letters in them (numbers, dates, punctuation): kept as they are. */
  skipped: number;
  notes: TranslationNote[];
};

export type TranslationResult =
  | {
      ok: true;
      /** Same format as the input; the host scans it before storing. */
      output: Buffer;
      format: FileFormat;
      report: TranslationReport;
      /** False when the usage could not be written; the reservation stays counted. */
      metered: boolean;
    }
  | { ok: false; errorCode: FileErrorCode; errorParams: Record<string, string | number> };

/** One paragraph, cell or cue; `parts` are its differently formatted pieces in reading order. */
export type TranslationUnit = { parts: string[] };

export type OpenedDocument = {
  units: TranslationUnit[];
  notes: TranslationNote[];
  /** Every text the file holds once written, those kept in the source language included. */
  texts(translations: readonly (readonly string[])[]): string[];
  /** `translations[i]` has as many entries as `units[i].parts`. */
  write(translations: readonly (readonly string[])[]): Promise<Buffer>;
};

export type XmlToken = { kind: XmlTokenKind; name: string; start: number; end: number };

export type XmlDialect = {
  localNames: boolean;
  paragraphs: ReadonlySet<string>;
  text: string;
  run: string;
  runProps: string;
  paragraphProps: string;
  breakers: ReadonlySet<string>;
  skip: ReadonlySet<string>;
};

export type XmlEdit = { start: number; end: number; value: string };

export type ElementRange = { name: string; start: number; end: number; selfClosing: boolean };

export type PropertiesBlock = ElementRange & { openEnd: number; children: ElementRange[] };

export type ScannedRun = { openEnd: number; key: string; props: PropertiesBlock | null };

export type TextSlot = { openStart: number; openEnd: number; closeStart: number; text: string };

export type ScannedParagraph = {
  openEnd: number;
  props: PropertiesBlock | null;
  runs: ScannedRun[];
  /** Slots that read as one piece: same run formatting and nothing between them. */
  groups: TextSlot[][];
  lastKey: string | null;
};

export type ScanFrame = {
  name: string;
  start: number;
  openEnd: number;
  paragraph: ScannedParagraph | null;
  run: ScannedRun | null;
  children: ElementRange[];
};

/** The part of JSZip's `internalStream` this module uses (not in its type definitions). */
export type Streamable = {
  internalStream(type: 'nodebuffer'): {
    on(event: 'data', listener: (chunk: Buffer) => void): void;
    on(event: 'error' | 'end', listener: () => void): void;
    pause(): void;
    resume(): void;
  };
};

export type ZipBounds = { maxEntries: number; maxUnpackedBytes: number };

export type OoxmlBounds = ZipBounds & { maxXmlElements: number };

/** Elements read so far over all parts of one file. */
export type XmlBudget = { limit: number; used: number };

export type PackageReader = {
  paths: string[];
  text(path: string): Promise<string>;
  build(changed: ReadonlyMap<string, string>): Promise<Buffer>;
};

/** A text file as literal pieces and unit numbers, so everything else stays byte for byte. */
export type TextPiece = string | { unit: number; escape: (value: string) => string };

export type WorkItem = { id: string; text: string };

export type TranslationRun = {
  request: TranslationRequest;
  signal: AbortSignal;
  usage: TranslationUsage[];
};

export type ScannedPart = {
  path: string;
  xml: string;
  dialect: XmlDialect;
  paragraphs: ScannedParagraph[];
};

/** Whether the text of the whole document read from the right before, and does after. */
export type DocumentTurn = { before: boolean; after: boolean; centresTitles: boolean };

/** A shape or table of a drawing, and whether its text is centred without saying so. */
export type DrawingFrame = { start: number; isCentred: boolean };

export type Toggle = {
  props: PropertiesBlock | null;
  parentOpenEnd: number;
  wrapper: string;
  name: string;
  after: ReadonlySet<string>;
};

export type ScanState = {
  xml: string;
  dialect: XmlDialect;
  stack: ScanFrame[];
  paragraphs: ScannedParagraph[];
  skipDepth: number;
};

export type Answers = Map<string, string>;

export type TranslationContext = {
  model: TranslationModelPort;
  run: TranslationRun;
  settings: TranslationSettingValues;
  /** Number of marked pieces by item id. */
  marks: ReadonlyMap<string, number>;
};

export type TranslationOutcome = { answers: Answers; missing: WorkItem[] };

export type Draft = {
  units: TranslationUnit[];
  pieces: TextPiece[];
  notes: Set<TranslationNote>;
};

export type TextEncoding = { label: TextEncodingLabel; bom: boolean };

export type TranslationTexts = {
  reason: Record<TranslationReason, string>;
  note: Record<TranslationNote, string>;
};
