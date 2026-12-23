import { ARROW, BOX, CANVAS, COLORS } from '../constants/visual.constants';
import { NodeShape, ShapeKind, TextAlign } from '../enums/visual.enum';
import type { FlowNodeBox, FlowRoute } from '../types/layout.types';
import type { Point, Shape } from '../types/visual.types';
import { textShape, textWidth } from './scene.utility';

export function labelSize(label: string): { width: number; height: number } {
  const estimate = textWidth(label, CANVAS.noteSize);
  const width = Math.min(BOX.maxWidth / 1.5, estimate + 10);
  return { width, height: CANVAS.noteSize * 2 * Math.ceil(estimate / width) };
}

/** How far a diamond's edge draws back from its corner, at `offset` from the middle of that side. */
function setBack(node: FlowNodeBox, offset: number, across: boolean): number {
  if (node.shape !== NodeShape.DIAMOND) {
    return 0;
  }
  const [side, depth] = across ? [node.height, node.width] : [node.width, node.height];
  return (Math.abs(offset) / (side / 2)) * (depth / 2);
}

/** Where the arrows between the same two boxes leave them, next to each other. */
function laneOffset(route: FlowRoute, across: boolean): number {
  const sides = [route.chain[0], route.chain.at(-1)].map((node) =>
    across ? (node?.height ?? 0) : (node?.width ?? 0),
  );
  const step = Math.min(ARROW.lane, Math.min(...sides) / (route.lanes + 1));
  return (route.lane - (route.lanes - 1) / 2) * step;
}

export function edgeShapes(route: FlowRoute, across: boolean): Shape[] {
  const offset = laneOffset(route, across);
  const points = route.chain.flatMap((node, index): Point[] => {
    const isEnd = index === 0 || index === route.chain.length - 1;
    const shift = isEnd ? offset : 0;
    const back = isEnd ? setBack(node, offset, across) : 0;
    const x = node.x + node.width / 2 + shift;
    const y = node.y + node.height / 2 + shift;
    const start = across ? { x: node.x + back, y } : { x, y: node.y + back };
    const end = across
      ? { x: node.x + node.width - back, y }
      : { x, y: node.y + node.height - back };
    if (index === 0) {
      return [end];
    }
    return index === route.chain.length - 1 ? [start] : [start, end];
  });
  if (route.reversed) {
    points.reverse();
  }
  const line: Shape = { kind: ShapeKind.LINE, points, stroke: COLORS.line, width: 1, arrow: true };
  if (route.label === undefined) {
    return [line];
  }
  const place = (route.lane + 0.5) / route.lanes;
  return [line, ...edgeLabel(route.label, points, route.reversed ? 1 - place : place)];
}

/** `place` is how far along the first part of the arrow its label stands. */
function edgeLabel(label: string, points: Point[], place: number): Shape[] {
  const [from, to] = points as [Point, Point];
  const size = labelSize(label);
  const area = {
    ...size,
    x: from.x + (to.x - from.x) * place - size.width / 2,
    y: from.y + (to.y - from.y) * place - size.height / 2,
  };
  return [
    { kind: ShapeKind.RECT, ...area, fill: COLORS.background },
    textShape(label, area, TextAlign.CENTER, CANVAS.noteSize, COLORS.muted),
  ];
}

/** What an arrow from a box to itself needs beside the box, with its label. */
export function loopMargin(label: string, across: boolean): number {
  if (label === '') {
    return ARROW.loop;
  }
  const size = labelSize(label);
  return ARROW.loop + (across ? size.height : size.width);
}

/** Out of the side no other arrow uses, and back into it. */
export function loopShapes(node: FlowNodeBox, label: string, across: boolean): Shape[] {
  const middle = { x: node.x + node.width / 2, y: node.y + node.height / 2 };
  const [side, depth] = across ? [node.height, node.width] : [node.width, node.height];
  const near = node.shape === NodeShape.DIAMOND ? side / 4 : side / 2;
  const at = (along: number, out: number): Point =>
    across
      ? { x: middle.x + along, y: middle.y + out }
      : { x: middle.x + out, y: middle.y + along };
  const out = side / 2 + ARROW.loop;
  const turn = depth / 4;
  const points = [at(-turn, near), at(-turn, out), at(turn, out), at(turn, near)];
  const line: Shape = { kind: ShapeKind.LINE, points, stroke: COLORS.line, width: 1, arrow: true };
  if (label === '') {
    return [line];
  }
  const size = labelSize(label);
  const corner = across
    ? { x: middle.x - size.width / 2, y: middle.y + out }
    : { x: middle.x + out, y: middle.y - size.height / 2 };
  const area = { ...corner, ...size };
  return [line, textShape(label, area, TextAlign.CENTER, CANVAS.noteSize, COLORS.muted)];
}
