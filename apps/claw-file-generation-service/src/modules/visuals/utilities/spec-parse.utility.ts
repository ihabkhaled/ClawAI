import { FileErrorCode } from '@claw/shared-types';

import { EMOJI_EXEMPT, EMOJI_PATTERN, LIMIT_UNITS } from '../constants/visual.constants';
import { VisualCheck, VisualType } from '../enums/visual.enum';
import { buildVisualSpecSchema } from '../schema/visual-spec.schema';
import type { MindNode, VisualLimits, VisualSpec } from '../types/visual.types';
import { VisualError } from './visual-error.utility';

export function within(got: number, limit: number, check: VisualCheck): void {
  if (got > limit) {
    const what = LIMIT_UNITS.get(check);
    throw new VisualError(FileErrorCode.LIMIT_EXCEEDED, check, {
      limit,
      got,
      ...(what === undefined ? {} : { what }),
    });
  }
}

/** Parse, size-check and clean one spec. Every refusal names the limit and what was asked. */
export function parseVisualSpec(
  json: string,
  limits: VisualLimits,
): { spec: VisualSpec; emojiRemoved: boolean } {
  within(Buffer.byteLength(json), limits.maxSpecBytes, VisualCheck.SPEC_BYTES);
  let emojiRemoved = false;
  let raw: unknown;
  try {
    raw = JSON.parse(json, (_key, value: unknown) => {
      if (typeof value !== 'string') {
        return value;
      }
      const cleaned = value.replace(EMOJI_PATTERN, (found) =>
        EMOJI_EXEMPT.test(found) ? found : '',
      );
      emojiRemoved ||= cleaned !== value;
      within(cleaned.length, limits.maxLabelChars, VisualCheck.LABEL_CHARS);
      return cleaned;
    });
    // Before the schema walks it: a deep or huge tree is refused by count first.
    checkTreeSize(raw, limits);
  } catch (error) {
    if (error instanceof VisualError) {
      throw error;
    }
    throw new VisualError(FileErrorCode.SOURCE_CORRUPT, VisualCheck.SPEC);
  }
  const parsed = buildVisualSpecSchema().safeParse(raw);
  if (!parsed.success) {
    throw new VisualError(FileErrorCode.SOURCE_CORRUPT, VisualCheck.SPEC);
  }
  checkSpecLimits(parsed.data, limits);
  return { spec: parsed.data, emojiRemoved };
}

function checkTreeSize(raw: unknown, limits: VisualLimits): void {
  const root = (raw as { root?: unknown } | null)?.root;
  if (root === undefined) {
    return;
  }
  const stack: unknown[] = [root];
  let count = 0;
  while (stack.length > 0) {
    const node = stack.pop() as MindNode | null;
    count += 1;
    within(count, limits.maxNodes, VisualCheck.NODES);
    if (Array.isArray(node?.children)) {
      stack.push(...node.children);
    }
  }
}

function checkSpecLimits(spec: VisualSpec, limits: VisualLimits): void {
  if (spec.type === VisualType.TIMELINE) {
    within(spec.events.length, limits.maxNodes, VisualCheck.NODES);
  }
  if (spec.type !== VisualType.FLOWCHART) {
    return;
  }
  within(spec.nodes.length, limits.maxNodes, VisualCheck.NODES);
  within(spec.edges.length, limits.maxEdges, VisualCheck.EDGES);
  const ids = new Set(spec.nodes.map((node) => node.id));
  const dangling = spec.edges.some((edge) => !ids.has(edge.from) || !ids.has(edge.to));
  if (ids.size !== spec.nodes.length || dangling) {
    throw new VisualError(FileErrorCode.SOURCE_CORRUPT, VisualCheck.SPEC);
  }
}
