import { z } from 'zod';

import {
  Aggregate,
  BarcodeFormat,
  ChartType,
  DataOrigin,
  FlowDirection,
  NodeShape,
  VisualType,
} from '../enums/visual.enum';
import type { MindNode } from '../types/visual.types';

/**
 * The only thing a model may write. It holds words, numbers and enums: no markup, path, URL,
 * image or code field exists, and unknown keys are rejected. Counts and lengths are checked
 * against the settings by the parser, so a refusal can name the number.
 */
// The type is inferred from the schema, so writing it out would duplicate every field.
// oxlint-disable-next-line typescript/explicit-function-return-type
export function buildVisualSpecSchema() {
  const text = z.string().trim().min(1);
  const base = {
    title: text.optional(),
    locale: z.string().max(20).optional(),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/u)
      .optional(),
  };
  const mind: z.ZodType<MindNode> = z.lazy(() =>
    z.strictObject({ label: text, children: z.array(mind).optional() }),
  );
  const node = z.strictObject({ id: text, label: text, shape: z.enum(NodeShape).optional() });
  const edge = z.strictObject({ from: text, to: text, label: text.optional() });
  /** Numbers in the spec itself (typed by the user, or recalled and then marked unverified). */
  const data = z.strictObject({
    categories: z.array(z.string().trim()).min(1),
    series: z
      .array(z.strictObject({ name: z.string().trim(), values: z.array(z.number().nullable()) }))
      .min(1),
  });
  /** Column names of an attached CSV; the server does the reading and the arithmetic. */
  const table = z.strictObject({
    category: text,
    values: z
      .array(z.strictObject({ column: text, aggregate: z.enum(Aggregate).optional() }))
      .min(1),
  });

  return z.discriminatedUnion('type', [
    z.strictObject({
      ...base,
      type: z.literal(VisualType.FLOWCHART),
      direction: z.enum(FlowDirection).optional(),
      nodes: z.array(node).min(1),
      edges: z.array(edge),
    }),
    z.strictObject({ ...base, type: z.literal(VisualType.MINDMAP), root: mind }),
    z.strictObject({
      ...base,
      type: z.literal(VisualType.TIMELINE),
      events: z.array(z.strictObject({ when: text, label: text })).min(1),
    }),
    z.strictObject({
      ...base,
      type: z.literal(VisualType.CHART),
      chart: z.enum(ChartType),
      xLabel: text.optional(),
      yLabel: text.optional(),
      dataOrigin: z.enum(DataOrigin).optional(),
      data: data.optional(),
      table: table.optional(),
    }),
    z.strictObject({
      ...base,
      type: z.literal(VisualType.BARCODE),
      text,
      format: z.enum(BarcodeFormat).optional(),
    }),
  ]);
}
