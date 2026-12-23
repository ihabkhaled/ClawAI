import { CANVAS, COLORS, PALETTE } from '../constants/visual.constants';
import { ShapeKind } from '../enums/visual.enum';
import type { MindPlaced, MindSide } from '../types/layout.types';
import type { LaidOutScene, MindmapSpec, MindNode, Point, Shape } from '../types/visual.types';
import { boxSize, moveShape, textShape } from './scene.utility';

/** The root in the middle, branches on both sides, each branch in its own colour. */
export function layoutMindmap(spec: MindmapSpec): LaidOutScene {
  const root = measure(spec.root, 0, spec.color ?? COLORS.nodeStroke);
  const both: MindSide[] = [
    { list: [], span: 0, direction: 1 },
    { list: [], span: 0, direction: -1 },
  ];
  for (const child of root.children) {
    const side = [...both].sort((a, b) => a.span - b.span)[0] as MindSide;
    side.list.push(child);
    side.span += child.span;
  }
  const height = both.reduce((most, side) => Math.max(most, side.span), root.height);
  const shapes: Shape[] = [];
  for (const side of both) {
    let top = (height - side.span) / 2;
    for (const child of side.list) {
      const from = { x: (side.direction * root.width) / 2, y: height / 2 };
      place(child, from, side.direction, top, shapes);
      top += child.span;
    }
  }
  shapes.push(...nodeShapes(root, -root.width / 2, height / 2 - root.height / 2));
  return shiftToZero(shapes, height, count(root));
}

function measure(node: MindNode, depth: number, color: string): MindPlaced {
  const size = boxSize(node.label);
  const children = (node.children ?? []).map((child, index) => {
    const branch = depth === 0 ? (PALETTE[index % PALETTE.length] ?? color) : color;
    return measure(child, depth + 1, branch);
  });
  const childSpan = children.reduce((sum, child) => sum + child.span, 0);
  const span = Math.max(size.height + CANVAS.gap / 3, childSpan);
  return { label: node.label, color, depth, ...size, span, children };
}

function count(node: MindPlaced): number {
  return node.children.reduce((sum, child) => sum + count(child), 1);
}

function place(
  node: MindPlaced,
  from: Point,
  direction: number,
  top: number,
  shapes: Shape[],
): void {
  const near = from.x + direction * CANVAS.gap;
  const middle = top + node.span / 2;
  const bend = from.x + (direction * CANVAS.gap) / 2;
  const points = [from, { x: bend, y: from.y }, { x: bend, y: middle }, { x: near, y: middle }];
  shapes.push({ kind: ShapeKind.LINE, points, stroke: node.color, width: 1.2 });
  const x = direction > 0 ? near : near - node.width;
  shapes.push(...nodeShapes(node, x, middle - node.height / 2));
  const childSpan = node.children.reduce((sum, child) => sum + child.span, 0);
  let childTop = top + (node.span - childSpan) / 2;
  for (const child of node.children) {
    place(child, { x: near + direction * node.width, y: middle }, direction, childTop, shapes);
    childTop += child.span;
  }
}

function nodeShapes(node: MindPlaced, x: number, y: number): Shape[] {
  const { width, height } = node;
  const fill = node.depth === 0 ? COLORS.nodeFill : COLORS.background;
  return [
    { kind: ShapeKind.RECT, x, y, width, height, fill, stroke: node.color, radius: 8 },
    textShape(node.label, { x: x + 4, y: y + 2, width: width - 8, height: height - 4 }),
  ];
}

function shiftToZero(shapes: Shape[], height: number, items: number): LaidOutScene {
  let min = 0;
  let max = 0;
  for (const shape of shapes) {
    const xs =
      shape.kind === ShapeKind.LINE || shape.kind === ShapeKind.POLYGON
        ? shape.points.map((point) => point.x)
        : [shape.x, shape.x + shape.width];
    for (const x of xs) {
      min = Math.min(min, x);
      max = Math.max(max, x);
    }
  }
  const moved = shapes.map((shape) => moveShape(shape, -min, 0));
  return { width: max - min, height, shapes: moved, items };
}
