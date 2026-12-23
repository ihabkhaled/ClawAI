/* eslint-disable security/detect-object-injection -- axis 0, 1 or 2 into 3-tuples */
import type { z } from 'zod';

import { LimitUnit } from '../../../common/enums';
import { STL_HEADER, STL_HEADER_BYTES, STL_TRIANGLE_BYTES } from '../constants/niche.constants';
import { NicheNote, NicheReason, StlBodyKind } from '../enums/niche.enums';
import { NicheError } from '../errors/niche.error';
import type { stlSpecSchema } from '../schemas/niche-spec.schemas';
import type { NicheBuild, NicheSettingValues, StlBody, Triangle, Vec3 } from '../types/niche.types';
import { roundTriangles, solidTriangles } from './stl-mesh.utility';
import { assertCount } from './text.utility';

function bodyTriangles(body: StlBody, limit: number): Triangle[] {
  if (body.kind === StlBodyKind.SOLID) {
    return solidTriangles(body.boxes, limit);
  }
  const inner = body.kind === StlBodyKind.TUBE ? body.innerRadius : 0;
  if (inner >= body.radius) {
    throw NicheError.failed(NicheReason.INVALID_SPEC);
  }
  return roundTriangles(body.at, body.radius, inner, body.height);
}

/** Every edge is used once in each direction: a closed, consistently wound mesh. */
export function isWatertight(triangles: readonly Triangle[]): boolean {
  const edges = new Map<string, number>();
  for (const [a, b, c] of triangles) {
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const start = from.join(',');
      const end = to.join(',');
      const forward = start < end;
      const key = forward ? `${start}|${end}` : `${end}|${start}`;
      // 1000 per use plus the direction: exactly two opposite uses give 2000.
      edges.set(key, (edges.get(key) ?? 0) + 1000 + (forward ? 1 : -1));
    }
  }
  return triangles.length > 0 && [...edges.values()].every((value) => value === 2000);
}

function bounds(triangles: readonly Triangle[]): [Vec3, Vec3] {
  const low: [number, number, number] = [Infinity, Infinity, Infinity];
  const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const triangle of triangles) {
    for (const point of triangle) {
      for (const axis of [0, 1, 2] as const) {
        low[axis] = Math.min(low[axis], point[axis]);
        high[axis] = Math.max(high[axis], point[axis]);
      }
    }
  }
  return [low, high];
}

/** Two bodies whose bounding boxes overlap would make a self-intersecting mesh. */
function assertApart(meshes: readonly Triangle[][]): void {
  const boxes = meshes.map((mesh) => bounds(mesh));
  for (const [index, [low, high]] of boxes.entries()) {
    const overlaps = boxes
      .slice(index + 1)
      .some(([otherLow, otherHigh]) =>
        ([0, 1, 2] as const).every(
          (axis) => low[axis] < otherHigh[axis] && otherLow[axis] < high[axis],
        ),
      );
    if (overlaps) {
      throw NicheError.failed(NicheReason.BODIES_OVERLAP);
    }
  }
}

function toBinary(triangles: readonly Triangle[]): Buffer {
  const bytes = Buffer.alloc(STL_HEADER_BYTES + 4 + triangles.length * STL_TRIANGLE_BYTES);
  bytes.write(STL_HEADER, 'ascii');
  bytes.writeUInt32LE(triangles.length, STL_HEADER_BYTES);
  let offset = STL_HEADER_BYTES + 4;
  for (const [a, b, c] of triangles) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const normal = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const length = Math.hypot(...normal) || 1;
    for (const value of [...normal.map((part) => part / length), ...a, ...b, ...c]) {
      offset = bytes.writeFloatLE(value, offset);
    }
    offset += 2;
  }
  return bytes;
}

/** Shape count and coordinate reach, checked before any geometry is built. */
function assertSize(spec: z.infer<typeof stlSpecSchema>, values: NicheSettingValues): void {
  let shapes = 0;
  const reach: number[] = [];
  for (const body of spec.bodies) {
    if (body.kind === StlBodyKind.SOLID) {
      shapes += body.boxes.length;
      assertCount(shapes, values.stlMaxBodies);
      for (const box of body.boxes) {
        reach.push(...box.at, ...box.at.map((value, axis) => value + (box.size[axis] ?? 0)));
      }
    } else {
      shapes += 1;
      reach.push(...body.at, body.radius * 2, body.height);
    }
  }
  assertCount(shapes, values.stlMaxBodies);
  const largest = reach.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
  assertCount(largest, values.stlMaxDimensionMm, LimitUnit.MILLIMETRES);
}

/** Boxes (added or cut), cylinders and tubes, in millimetres. No code is ever executed. */
export function buildStl(
  spec: z.infer<typeof stlSpecSchema>,
  values: NicheSettingValues,
): NicheBuild {
  assertSize(spec, values);
  const meshes: Triangle[][] = [];
  let total = 0;
  for (const body of spec.bodies) {
    const mesh = bodyTriangles(body, values.stlMaxTriangles - total);
    total += mesh.length;
    assertCount(total, values.stlMaxTriangles);
    meshes.push(mesh);
  }
  if (!meshes.every((mesh) => isWatertight(mesh))) {
    throw NicheError.failed(NicheReason.NOT_WATERTIGHT);
  }
  assertApart(meshes);
  const triangles = meshes.flat();
  const bytes = toBinary(triangles);
  if (bytes.readUInt32LE(STL_HEADER_BYTES) !== triangles.length || triangles.length === 0) {
    throw NicheError.verify('stlTriangles');
  }
  return { bytes, notes: [NicheNote.STL_UNITS_MM] };
}
