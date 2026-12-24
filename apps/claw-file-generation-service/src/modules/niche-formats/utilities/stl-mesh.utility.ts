/* eslint-disable security/detect-object-injection -- numeric indexes into 3-tuples and our own grid */
import { STL_CIRCLE_SEGMENTS, STL_PRECISION } from '../constants/niche.constants';
import type { BoxCut, Triangle, Vec3, VoxelGrid } from '../types/niche.types';

export function roundMm(value: number): number {
  return Math.round(value * STL_PRECISION) / STL_PRECISION;
}

function axisCuts(boxes: readonly BoxCut[], axis: 0 | 1 | 2): number[] {
  const values = boxes.flatMap((box) => [
    roundMm(box.at[axis]),
    roundMm(box.at[axis] + box.size[axis]),
  ]);
  return [...new Set(values)].sort((left, right) => left - right);
}

function cellIndex(grid: VoxelGrid, x: number, y: number, z: number): number {
  return (z * grid.size[1] + y) * grid.size[0] + x;
}

/** Fills or clears the cells one box covers. */
function paint(grid: VoxelGrid, box: BoxCut): void {
  const range = (axis: 0 | 1 | 2): [number, number] => [
    grid.axes[axis].indexOf(roundMm(box.at[axis])),
    grid.axes[axis].indexOf(roundMm(box.at[axis] + box.size[axis])),
  ];
  const [x0, x1] = range(0);
  const [y0, y1] = range(1);
  const [z0, z1] = range(2);
  for (let z = z0; z < z1; z += 1) {
    for (let y = y0; y < y1; y += 1) {
      const row = cellIndex(grid, 0, y, z);
      grid.filled.fill(box.cut ? 0 : 1, row + x0, row + x1);
    }
  }
}

/** Axis-aligned boxes added and cut in order, on the grid of their own coordinates. */
function voxelise(boxes: readonly BoxCut[]): VoxelGrid {
  const axes = [axisCuts(boxes, 0), axisCuts(boxes, 1), axisCuts(boxes, 2)] as const;
  const size = [axes[0].length - 1, axes[1].length - 1, axes[2].length - 1] as const;
  const filled = new Uint8Array(size[0] * size[1] * size[2]);
  const grid: VoxelGrid = { axes, size, filled };
  for (const box of boxes) {
    paint(grid, box);
  }
  return grid;
}

function isFilled(grid: VoxelGrid, cell: readonly number[]): boolean {
  const [x = 0, y = 0, z = 0] = cell;
  const inside =
    x >= 0 && y >= 0 && z >= 0 && x < grid.size[0] && y < grid.size[1] && z < grid.size[2];
  return inside && grid.filled[cellIndex(grid, x, y, z)] === 1;
}

/** The two triangles of one cell face, wound so the normal points out of the solid. */
function cellFace(grid: VoxelGrid, cell: readonly number[], axis: number, side: 0 | 1): Triangle[] {
  const corner = (du: number, dv: number): Vec3 => {
    const offsets = [0, 0, 0];
    offsets[axis] = side;
    offsets[(axis + 1) % 3] = du;
    offsets[(axis + 2) % 3] = dv;
    const at = (index: 0 | 1 | 2): number =>
      grid.axes[index][(cell[index] ?? 0) + (offsets[index] ?? 0)] ?? 0;
    return [at(0), at(1), at(2)];
  };
  const [a, b, c, d] = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)];
  return side === 1
    ? [
        [a, b, c],
        [a, c, d],
      ]
    : [
        [a, c, b],
        [a, d, c],
      ];
}

function cellTriangles(grid: VoxelGrid, cell: readonly number[]): Triangle[] {
  return [0, 1, 2].flatMap((axis) =>
    ([0, 1] as const).flatMap((side) => {
      const neighbour = cell.map((value, at) => (at === axis ? value + side * 2 - 1 : value));
      return isFilled(grid, neighbour) ? [] : cellFace(grid, cell, axis, side);
    }),
  );
}

/** Boundary faces of a box solid; `limit` stops a huge grid early. */
export function solidTriangles(boxes: readonly BoxCut[], limit: number): Triangle[] {
  const grid = voxelise(boxes);
  const [width, depth] = grid.size;
  const triangles: Triangle[] = [];
  for (let index = 0; index < grid.filled.length && triangles.length <= limit; index += 1) {
    if (grid.filled[index] === 1) {
      const cell = [
        index % width,
        Math.floor(index / width) % depth,
        Math.floor(index / (width * depth)),
      ];
      triangles.push(...cellTriangles(grid, cell));
    }
  }
  return triangles;
}

/** A cylinder, or a tube when `inner` is above zero. */
export function roundTriangles(
  at: Vec3,
  radius: number,
  inner: number,
  height: number,
): Triangle[] {
  const ring = (r: number, step: number, z: number): Vec3 => {
    const angle = ((step % STL_CIRCLE_SEGMENTS) / STL_CIRCLE_SEGMENTS) * 2 * Math.PI;
    const x = at[0] + r * Math.cos(angle);
    const y = at[1] + r * Math.sin(angle);
    return [roundMm(x), roundMm(y), roundMm(at[2] + z)];
  };
  const triangles: Triangle[] = [];
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): void => {
    triangles.push([a, b, c], [a, c, d]);
  };
  const bottom: Vec3 = [roundMm(at[0]), roundMm(at[1]), roundMm(at[2])];
  const top: Vec3 = [bottom[0], bottom[1], roundMm(at[2] + height)];
  for (let step = 0; step < STL_CIRCLE_SEGMENTS; step += 1) {
    const [a, b] = [ring(radius, step, 0), ring(radius, step + 1, 0)];
    const [c, d] = [ring(radius, step + 1, height), ring(radius, step, height)];
    quad(a, b, c, d);
    if (inner <= 0) {
      triangles.push([bottom, b, a], [top, d, c]);
      continue;
    }
    const [e, f] = [ring(inner, step, 0), ring(inner, step + 1, 0)];
    const [g, h] = [ring(inner, step + 1, height), ring(inner, step, height)];
    quad(f, e, h, g);
    quad(d, c, g, h);
    quad(b, a, e, f);
  }
  return triangles;
}
