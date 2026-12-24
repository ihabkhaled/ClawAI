import { ARROW, BOX, CANVAS, COLORS } from '../constants/visual.constants';
import { FlowDirection, NodeShape, ShapeKind } from '../enums/visual.enum';
import type { FlowNodeBox, FlowRoute } from '../types/layout.types';
import type { FlowchartSpec, LaidOutScene, Shape } from '../types/visual.types';
import { edgeShapes, labelSize, loopMargin, loopShapes } from './flowchart-arrows.utility';
import { boxSize, textShape } from './scene.utility';

/**
 * A layered layout (rank by longest path, barycenter ordering, straight segments through
 * placeholder slots so long edges do not cross boxes). Our own code: no Graphviz is shipped.
 */
export function layoutFlowchart(spec: FlowchartSpec): LaidOutScene {
  const loops = grouped(
    spec.edges.filter((edge) => edge.from === edge.to),
    (edge) => edge.from,
  );
  const across = spec.direction === FlowDirection.ACROSS;
  const boxes = new Map<string, FlowNodeBox>();
  for (const node of spec.nodes) {
    const shape = node.shape ?? NodeShape.BOX;
    const size = boxSize(node.label);
    const grow = shape === NodeShape.DIAMOND ? 1.5 : 1;
    const area = { x: 0, y: 0, width: size.width * grow, height: size.height * grow };
    const own = loops.get(node.id);
    const margin = own === undefined ? 0 : loopMargin(loopLabel(own), across);
    const place = { id: node.id, label: node.label, shape, rank: 0, margin, room: 0 };
    boxes.set(node.id, { ...area, ...place });
  }
  const between = { ...spec, edges: spec.edges.filter((edge) => edge.from !== edge.to) };
  const routes = buildRoutes(between, boxes);
  const layers = buildLayers(boxes, routes);
  orderLayers(layers, routes);
  const { width, height } = placeLayers(layers, across, layerGap(routes, across));
  const arrows = routes.flatMap((route) => edgeShapes(route, across));
  for (const [id, own] of loops) {
    arrows.push(...loopShapes(boxes.get(id) as FlowNodeBox, loopLabel(own), across));
  }
  // Labels and their backgrounds last, or an arrow that crosses one would run through its words.
  const shapes = [
    ...arrows.filter((shape) => shape.kind === ShapeKind.LINE),
    ...arrows.filter((shape) => shape.kind !== ShapeKind.LINE),
  ];
  for (const node of boxes.values()) {
    shapes.push(...nodeShapes(node, spec.color ?? COLORS.nodeStroke));
  }
  return { width, height, shapes, items: boxes.size };
}

function grouped<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

function loopLabel(edges: FlowchartSpec['edges']): string {
  return edges.flatMap((edge) => edge.label ?? []).join(', ');
}

/** Edges that close a loop, and a topological order of what is left (no recursion). */
function findLoops(spec: FlowchartSpec): { reversed: Set<number>; order: string[] } {
  const next = new Map<string, number[]>(spec.nodes.map((node) => [node.id, []]));
  for (const [index, edge] of spec.edges.entries()) {
    next.get(edge.from)?.push(index);
  }
  const reversed = new Set<number>();
  const open = new Map<string, boolean>();
  const order: string[] = [];
  for (const root of next.keys()) {
    const stack = open.has(root) ? [] : [{ id: root, at: 0 }];
    open.set(root, open.get(root) ?? true);
    while (stack.length > 0) {
      const frame = stack.at(-1) as { id: string; at: number };
      const index = next.get(frame.id)?.[frame.at];
      frame.at += 1;
      if (index === undefined) {
        stack.pop();
        open.set(frame.id, false);
        order.push(frame.id);
        continue;
      }
      const target = spec.edges.at(index)?.to ?? frame.id;
      if (open.get(target) === true) {
        reversed.add(index);
      } else if (!open.has(target)) {
        open.set(target, true);
        stack.push({ id: target, at: 0 });
      }
    }
  }
  return { reversed, order: order.reverse() };
}

/** Loop edges are ranked backwards and still drawn pointing the right way. */
function buildRoutes(spec: FlowchartSpec, boxes: Map<string, FlowNodeBox>): FlowRoute[] {
  const { reversed, order } = findLoops(spec);
  const routes = spec.edges.map((edge, index): FlowRoute => {
    const back = reversed.has(index);
    const top = boxes.get(back ? edge.to : edge.from) as FlowNodeBox;
    const bottom = boxes.get(back ? edge.from : edge.to) as FlowNodeBox;
    return { chain: [top, bottom], reversed: back, label: edge.label, lane: 0, lanes: 1 };
  });
  const ends = ({ chain }: FlowRoute): string => JSON.stringify(chain.map((node) => node.id));
  for (const same of grouped(routes, ends).values()) {
    for (const [lane, route] of same.entries()) {
      Object.assign(route, { lane, lanes: same.length });
    }
  }
  const leaving = new Map<string, FlowRoute[]>();
  for (const route of routes) {
    const id = route.chain[0]?.id ?? '';
    leaving.set(id, [...(leaving.get(id) ?? []), route]);
  }
  for (const id of order) {
    for (const route of leaving.get(id) ?? []) {
      const [top, bottom] = route.chain as [FlowNodeBox, FlowNodeBox];
      bottom.rank = Math.max(bottom.rank, top.rank + 1);
    }
  }
  return routes;
}

function buildLayers(boxes: Map<string, FlowNodeBox>, routes: FlowRoute[]): FlowNodeBox[][] {
  const ranks = new Map<number, FlowNodeBox[]>();
  const add = (node: FlowNodeBox): void => {
    const layer = ranks.get(node.rank) ?? [];
    layer.push(node);
    ranks.set(node.rank, layer);
  };
  for (const node of boxes.values()) {
    add(node);
  }
  for (const route of routes) {
    const [top, bottom] = route.chain as [FlowNodeBox, FlowNodeBox];
    const slots: FlowNodeBox[] = [];
    for (let rank = top.rank + 1; rank < bottom.rank; rank += 1) {
      const area = { x: 0, y: 0, width: 8, height: 8 };
      const place = { id: '', label: '', shape: NodeShape.BOX, rank, margin: 0, room: 0 };
      const slot = { ...area, ...place };
      slots.push(slot);
      add(slot);
    }
    route.chain = [top, ...slots, bottom];
  }
  return Array.from({ length: ranks.size }, (_, rank) => ranks.get(rank) ?? []);
}

function orderLayers(layers: FlowNodeBox[][], routes: FlowRoute[]): void {
  const above = new Map<FlowNodeBox, FlowNodeBox[]>();
  for (const route of routes) {
    for (let index = 1; index < route.chain.length; index += 1) {
      const node = route.chain.at(index) as FlowNodeBox;
      const parents = above.get(node) ?? [];
      parents.push(route.chain.at(index - 1) as FlowNodeBox);
      above.set(node, parents);
    }
  }
  for (let rank = 1; rank < layers.length; rank += 1) {
    const previous = new Map((layers.at(rank - 1) ?? []).map((node, index) => [node, index]));
    const scored = (layers.at(rank) ?? []).map((node, index) => {
      const parents = above.get(node) ?? [];
      const total = parents.reduce((sum, parent) => sum + (previous.get(parent) ?? 0), 0);
      return { node, at: parents.length === 0 ? index : total / parents.length };
    });
    const sorted = scored.sort((a, b) => a.at - b.at).map((entry) => entry.node);
    layers.splice(rank, 1, sorted);
  }
}

/** The space between two rows: enough for the labels standing in it, one after the other. */
function layerGap(routes: FlowRoute[], across: boolean): number {
  const labels = routes.map((route) => {
    if (route.label === undefined) {
      return 0;
    }
    const size = labelSize(route.label);
    const next = (route.reversed ? route.chain.at(-2) : route.chain[1]) as FlowNodeBox;
    // Two labels leaving one box stand half as far apart as the boxes they lead to.
    next.room = Math.max(next.room, (across ? size.height : size.width) * 2 - CANVAS.gap / 2);
    return (across ? size.width : size.height) * route.lanes + ARROW.bare;
  });
  return labels.reduce((most, room) => Math.max(most, room), CANVAS.gap);
}

function placeLayers(
  layers: FlowNodeBox[][],
  across: boolean,
  gap: number,
): { width: number; height: number } {
  const breadth = (node: FlowNodeBox): number =>
    Math.max((across ? node.height : node.width) + node.margin * 2, node.room);
  const depth = (node: FlowNodeBox): number => (across ? node.width : node.height);
  const spread = (layer: FlowNodeBox[]): number =>
    layer.reduce((sum, node) => sum + breadth(node) + CANVAS.gap / 2, -CANVAS.gap / 2);
  const widest = layers.reduce((most, layer) => Math.max(most, spread(layer)), 0);
  let along = 0;
  for (const layer of layers) {
    const thickness = layer.reduce((most, node) => Math.max(most, depth(node)), 0);
    let offset = (widest - spread(layer)) / 2;
    for (const node of layer) {
      // An arrow runs straight past the boxes of a row, and only turns between two rows.
      if (node.id === '') {
        Object.assign(node, across ? { width: thickness } : { height: thickness });
      }
      const centreAlong = along + thickness / 2;
      const centreAcross = offset + breadth(node) / 2;
      node.x = (across ? centreAlong : centreAcross) - node.width / 2;
      node.y = (across ? centreAcross : centreAlong) - node.height / 2;
      offset += breadth(node) + CANVAS.gap / 2;
    }
    along += thickness + gap;
  }
  along -= gap;
  return across ? { width: along, height: widest } : { width: widest, height: along };
}

function nodeShapes(node: FlowNodeBox, stroke: string): Shape[] {
  const { x, y, width, height } = node;
  const fill = COLORS.nodeFill;
  const radius = node.shape === NodeShape.ROUND ? height / 2 : 4;
  const outline: Shape =
    node.shape === NodeShape.DIAMOND
      ? {
          kind: ShapeKind.POLYGON,
          points: [
            { x: x + width / 2, y },
            { x: x + width, y: y + height / 2 },
            { x: x + width / 2, y: y + height },
            { x, y: y + height / 2 },
          ],
          fill,
          stroke,
        }
      : { kind: ShapeKind.RECT, x, y, width, height, fill, stroke, radius };
  const inset = node.shape === NodeShape.DIAMOND ? width / 6 : BOX.padding / 2;
  const area = { x: x + inset, y: y + 2, width: width - inset * 2, height: height - 4 };
  return [outline, textShape(node.label, area)];
}
