import { COLORS, VISUAL_FONTS } from '../constants/visual.constants';
import { ShapeKind, TextAlign } from '../enums/visual.enum';
import type { Point, Scene, Shape } from '../types/visual.types';

/**
 * The only place a scene becomes Typst. Words are emitted as string literals and never as markup,
 * so `#read`, `#import` or `#set` typed into a label is printed, not run. Numbers are our own;
 * colours were validated as #RRGGBB (or our own #RRGGBBAA).
 */
export function sceneToTypst(scene: Scene, rtl: boolean): string {
  const fonts = VISUAL_FONTS.map(literal).join(', ');
  const preamble = [
    `#set page(width: ${pt(scene.width)}, height: ${pt(scene.height)}, margin: 0pt, fill: ${paint(COLORS.background)})`,
    `#set text(font: (${fonts}), dir: ${rtl ? 'rtl' : 'ltr'}, hyphenate: false)`,
    '#set par(leading: 0.5em)',
    // Shrinks a label that is still taller than its box, so nothing spills over its neighbours.
    '#let fit(w, h, al, body) = context { let s = measure(block(width: w, body)); let r = if s.height > h { h / s.height } else { 1 }; box(width: w, height: h, align(al + horizon, scale(r * 100%, block(width: w, align(al, body))))) }',
  ];
  return `${preamble.join('\n')}\n${scene.shapes.map(shapeToTypst).join('\n')}\n`;
}

export function literal(value: string): string {
  let escaped = '';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\\' || char === '"') {
      escaped += `\\${char}`;
    } else if (char === '\n') {
      escaped += '\\n';
    } else if (code >= 0x20 && code !== 0x7f) {
      escaped += char;
    } else {
      escaped += ' ';
    }
  }
  return `"${escaped}"`;
}

function pt(value: number): string {
  return `${(Number.isFinite(value) ? value : 0).toFixed(2)}pt`;
}

function paint(color: string): string {
  return `rgb(${literal(color)})`;
}

function place(x: number, y: number, body: string): string {
  return `#place(top + left, dx: ${pt(x)}, dy: ${pt(y)}, ${body})`;
}

function outline(color: string | undefined): string {
  return color === undefined ? 'none' : `1pt + ${paint(color)}`;
}

function vertex(point: Point): string {
  return `(${pt(point.x)}, ${pt(point.y)})`;
}

function polygon(points: Point[], fill: string, edge: string): string {
  const vertices = points.map(vertex).join(', ');
  return `#place(top + left, polygon(fill: ${fill}, stroke: ${edge}, ${vertices}))`;
}

function arrowHead(points: Point[], color: string): string {
  const tip = points.at(-1) as Point;
  const tail = points.at(-2) as Point;
  const angle = Math.atan2(tip.y - tail.y, tip.x - tail.x);
  const wing = (turn: number): Point => ({
    x: tip.x - 7 * Math.cos(angle + turn),
    y: tip.y - 7 * Math.sin(angle + turn),
  });
  return polygon([tip, wing(0.45), wing(-0.45)], paint(color), 'none');
}

function polyline(shape: Extract<Shape, { kind: ShapeKind.LINE }>): string {
  const lines = shape.points.slice(1).map((point, index) => {
    const from = vertex(shape.points.at(index) as Point);
    const pen = `${pt(shape.width)} + ${paint(shape.stroke)}`;
    return `#place(top + left, line(start: ${from}, end: ${vertex(point)}, stroke: ${pen}))`;
  });
  if (shape.arrow === true) {
    lines.push(arrowHead(shape.points, shape.stroke));
  }
  return lines.join('\n');
}

function shapeToTypst(shape: Shape): string {
  switch (shape.kind) {
    case ShapeKind.RECT:
    case ShapeKind.ELLIPSE: {
      const radius = shape.kind === ShapeKind.RECT ? `, radius: ${pt(shape.radius ?? 0)}` : '';
      const name = shape.kind === ShapeKind.RECT ? 'rect' : 'ellipse';
      const body = `${name}(width: ${pt(shape.width)}, height: ${pt(shape.height)}, fill: ${paint(shape.fill)}, stroke: ${outline(shape.stroke)}${radius})`;
      return place(shape.x, shape.y, body);
    }
    case ShapeKind.POLYGON:
      return polygon(shape.points, paint(shape.fill), outline(shape.stroke));
    case ShapeKind.LINE:
      return polyline(shape);
    case ShapeKind.TEXT: {
      const align = shape.align === TextAlign.CENTER ? 'center' : shape.align;
      const weight = shape.bold === true ? '"bold"' : '"regular"';
      const body = `text(size: ${pt(shape.size)}, fill: ${paint(shape.color)}, weight: ${weight}, ${literal(shape.text)})`;
      return place(
        shape.x,
        shape.y,
        `fit(${pt(shape.width)}, ${pt(shape.height)}, ${align}, ${body})`,
      );
    }
  }
}
