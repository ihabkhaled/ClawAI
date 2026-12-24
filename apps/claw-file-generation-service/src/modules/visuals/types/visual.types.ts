import type { FileErrorCode } from '@claw/shared-types';
import type { z } from 'zod';

import type { ShapeKind, TextAlign, VisualCheck, VisualFormat } from '../enums/visual.enum';
import type { buildVisualSpecSchema } from '../schema/visual-spec.schema';
import type { visualsSettings } from '../settings/visuals.settings';

export type VisualSpec = z.infer<ReturnType<typeof buildVisualSpecSchema>>;
export type FlowchartSpec = Extract<VisualSpec, { nodes: unknown }>;
export type MindmapSpec = Extract<VisualSpec, { root: unknown }>;
export type TimelineSpec = Extract<VisualSpec, { events: unknown }>;
export type BarcodeSpec = Extract<VisualSpec, { text: unknown }>;
export type ChartSpec = Extract<VisualSpec, { chart: unknown }>;

export type MindNode = { label: string; children?: MindNode[] | undefined };

type Settings = typeof visualsSettings.settings;

export type VisualLimits = {
  [Name in keyof Settings]: Settings[Name]['default'] extends boolean ? boolean : number;
};

/** Widths of bars and spaces by turns, in modules. */
export type Barcode = { bars: number[]; text: string };

export type Point = { x: number; y: number };

export type BoxArea = { x: number; y: number; width: number; height: number };

export type Shape =
  | (BoxArea & { kind: ShapeKind.RECT; fill: string; stroke?: string; radius?: number })
  | (BoxArea & { kind: ShapeKind.ELLIPSE; fill: string; stroke?: string })
  | { kind: ShapeKind.POLYGON; points: Point[]; fill: string; stroke?: string }
  | { kind: ShapeKind.LINE; points: Point[]; stroke: string; width: number; arrow?: boolean }
  | (BoxArea & {
      kind: ShapeKind.TEXT;
      text: string;
      size: number;
      color: string;
      align: TextAlign;
      bold?: boolean;
    });

/** Everything is in points; the emitter is the only thing that turns it into Typst. */
export type Scene = { width: number; height: number; shapes: Shape[] };

/** `items` is the number of nodes, events or data points drawn. */
export type LaidOutScene = Scene & { items: number };

export type ChartData = {
  categories: string[];
  series: Array<{ name: string; values: Array<number | null> }>;
  skippedRows: number;
  /** Scatter only: the x value of each category. Absent when the x column holds names. */
  xValues?: number[];
};

/** A character that may group thousands or start the decimals. */
export type NumberSeparator = '.' | ',';

/** How "1.500" and "1,500" are read when nothing in the column says; null = left out. */
export type UnprovenMarks = Record<NumberSeparator, NumberSeparator | null>;

export type RenderRequest = {
  source: string;
  formats: VisualFormat[];
  pngScale: number;
  workspace: string;
  fontDirectories: string[];
};

export type RenderReply =
  { ok: true; files: Partial<Record<VisualFormat, Uint8Array>>; flatPng: boolean } | { ok: false };

export type RenderedVisual = { format: VisualFormat; bytes: Buffer };

export type VisualResult = { files: RenderedVisual[]; skippedRows: number; emojiRemoved: boolean };

export type VisualFailure = {
  code: FileErrorCode;
  check: VisualCheck;
  params: Record<string, string | number>;
};

export type VisualRenderOptions = {
  formats: VisualFormat[];
  /** CSV text already scanned, owner-checked and fully extracted (never a truncated extract). */
  csv?: string | undefined;
  limits?: Partial<VisualLimits>;
  signal?: AbortSignal;
};
