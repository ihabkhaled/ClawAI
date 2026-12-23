import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { FileErrorCode } from '@claw/shared-types';

import { LimitUnit } from '../../../common/enums';
import { VISUAL_FONT_DIRECTORIES } from '../constants/visual.constants';
import { DataOrigin, VisualCheck, VisualFormat, VisualType } from '../enums/visual.enum';
import { renderInProcess } from '../render/render-process.utility';
import { visualsSettings } from '../settings/visuals.settings';
import type {
  LaidOutScene,
  Scene,
  VisualLimits,
  VisualRenderOptions,
  VisualResult,
  VisualSpec,
} from '../types/visual.types';
import { VISUAL_TRANSLATIONS } from '../visuals-translations';
import { layoutBarcode } from './barcode.utility';
import { resolveChartData } from './chart-data.utility';
import { layoutChart } from './chart-layout.utility';
import { visualLanguage } from './chart-number.utility';
import { layoutFlowchart } from './flowchart-layout.utility';
import { layoutMindmap } from './mindmap-layout.utility';
import { frameScene, isRtl, mirrorScene } from './scene.utility';
import { parseVisualSpec, within } from './spec-parse.utility';
import { layoutTimeline } from './timeline-layout.utility';
import { sceneToTypst } from './typst-scene.utility';
import { verifyOutput, verifyScene } from './verify-visual.utility';
import { VisualError } from './visual-error.utility';

export function defaultVisualLimits(): VisualLimits {
  return Object.fromEntries(
    Object.entries(visualsSettings.settings).map(([name, definition]) => [
      name,
      definition.default,
    ]),
  ) as VisualLimits;
}

/**
 * Spec (JSON text) to verified files. Throws VisualError for every expected failure; all requested
 * formats or none.
 */
export async function renderVisual(
  specJson: string,
  options: VisualRenderOptions,
): Promise<VisualResult> {
  const limits: VisualLimits = { ...defaultVisualLimits(), ...options.limits };
  const formats = [...new Set(options.formats)];
  checkSwitches(formats, limits);
  const { spec, emojiRemoved } = parseVisualSpec(specJson, limits);
  const { scene, rtl, skippedRows } = buildScene(spec, options.csv, limits);
  verifyScene(scene);
  const pngScale = formats.includes(VisualFormat.PNG) ? pngScaleFor(scene, limits) : 1;
  const workspace = await mkdtemp(join(tmpdir(), 'claw-visual-'));
  try {
    const reply = await renderInProcess(
      {
        source: sceneToTypst(scene, rtl),
        formats,
        pngScale,
        workspace,
        fontDirectories: [...VISUAL_FONT_DIRECTORIES],
      },
      {
        timeoutMs: limits.renderTimeoutMs,
        memoryMb: limits.renderMemoryMb,
        maxProcessMb: limits.renderMaxProcessMb,
        signal: options.signal,
      },
    );
    const files = formats.map((format) => {
      const bytes = Buffer.from(new Map(Object.entries(reply.files)).get(format) ?? []);
      verifyOutput(format, bytes, reply.flatPng);
      return { format, bytes };
    });
    const total = files.reduce((sum, file) => sum + file.bytes.length, 0);
    within(total, limits.maxOutputBytes, VisualCheck.OUTPUT_BYTES);
    return { files, skippedRows, emojiRemoved };
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}

function checkSwitches(formats: VisualFormat[], limits: VisualLimits): void {
  const allowed = new Map<VisualFormat, boolean>([
    [VisualFormat.SVG, limits.svgEnabled],
    [VisualFormat.PNG, limits.pngEnabled],
    [VisualFormat.PDF, limits.pdfEnabled],
  ]);
  if (
    !limits.enabled ||
    formats.length === 0 ||
    formats.some((format) => allowed.get(format) !== true)
  ) {
    throw new VisualError(FileErrorCode.ENGINE_UNAVAILABLE, VisualCheck.FORMAT_OFF);
  }
}

function pngScaleFor(scene: Scene, limits: VisualLimits): number {
  const side = Math.max(scene.width, scene.height);
  const fit = Math.min(
    limits.maxPngSidePx / side,
    Math.sqrt(limits.maxPngPixels / (scene.width * scene.height)),
  );
  // Below one pixel per point the words stop being readable: refuse (SVG and PDF still work).
  if (fit < 1) {
    const [limit, got] =
      side > limits.maxPngSidePx
        ? [limits.maxPngSidePx, side]
        : [limits.maxPngPixels, scene.width * scene.height];
    throw new VisualError(FileErrorCode.LIMIT_EXCEEDED, VisualCheck.PNG_SIZE, {
      limit,
      got: Math.ceil(got),
      what: LimitUnit.PIXELS,
    });
  }
  return Math.min(limits.pngScale, fit * 0.999);
}

/** The words a reader sees, used to pick the reading direction. */
function specTexts(spec: VisualSpec): string[] {
  const hidden = new Set(['type', 'id', 'from', 'to', 'locale', 'chart', 'column', 'category']);
  const texts: string[] = [];
  JSON.stringify(spec, (key, value: unknown) => {
    if (typeof value === 'string' && !hidden.has(key)) {
      texts.push(value);
    }
    return value;
  });
  return texts;
}

function buildScene(
  spec: VisualSpec,
  csv: string | undefined,
  limits: VisualLimits,
): { scene: LaidOutScene; rtl: boolean; skippedRows: number } {
  const notes: string[] = [];
  const texts = specTexts(spec);
  const words = VISUAL_TRANSLATIONS[visualLanguage(spec.locale)];
  let skippedRows = 0;
  let laid: LaidOutScene;
  let rtl = isRtl(texts);
  switch (spec.type) {
    case VisualType.FLOWCHART:
      laid = layoutFlowchart(spec);
      break;
    case VisualType.MINDMAP:
      laid = layoutMindmap(spec);
      break;
    case VisualType.TIMELINE:
      laid = layoutTimeline(spec);
      break;
    case VisualType.CHART: {
      const data = resolveChartData(spec, csv, limits);
      skippedRows = data.skippedRows;
      rtl = isRtl([...texts, ...data.categories, ...data.series.map((entry) => entry.name)]);
      laid = layoutChart(spec, data);
      // Only numbers the user supplied go without the warning.
      if (spec.table === undefined && spec.dataOrigin !== DataOrigin.USER) {
        notes.push(words.illustrative);
      }
      if (skippedRows > 0) {
        notes.push(words.skipped.replace('{count}', String(skippedRows)));
      }
      break;
    }
    case VisualType.BARCODE:
      laid = layoutBarcode(spec);
      // Bars are read from left to right in every language.
      rtl = false;
      break;
  }
  const framed = frameScene(rtl ? mirrorScene(laid) : laid, spec.title, notes);
  return { scene: framed, rtl, skippedRows };
}
