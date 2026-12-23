import { FileErrorCode } from '@claw/shared-types';

import { SVG_FORBIDDEN } from '../constants/visual.constants';
import { ShapeKind, VisualCheck, VisualFormat } from '../enums/visual.enum';
import type { Scene } from '../types/visual.types';
import { VisualError } from './visual-error.utility';

/** Nothing is reported done until every file looks like what it claims to be. */
export function verifyOutput(format: VisualFormat, bytes: Buffer, flatPng: boolean): void {
  if (!isValid(format, bytes, flatPng)) {
    throw new VisualError(FileErrorCode.VERIFY_FAILED, VisualCheck.OUTPUT);
  }
}

/** Every box and line lies inside the canvas. */
export function verifyScene(scene: Scene): void {
  const inside = (x: number, y: number): boolean =>
    x >= -1 && y >= -1 && x <= scene.width + 1 && y <= scene.height + 1;
  const ok = scene.shapes.every((shape) =>
    shape.kind === ShapeKind.LINE || shape.kind === ShapeKind.POLYGON
      ? shape.points.every((point) => inside(point.x, point.y))
      : inside(shape.x, shape.y) && inside(shape.x + shape.width, shape.y + shape.height),
  );
  if (!ok) {
    throw new VisualError(FileErrorCode.VERIFY_FAILED, VisualCheck.OUTPUT);
  }
}

function isValid(format: VisualFormat, bytes: Buffer, flatPng: boolean): boolean {
  switch (format) {
    case VisualFormat.PNG:
      return (
        !flatPng &&
        bytes.length > 24 &&
        bytes.subarray(1, 4).toString('latin1') === 'PNG' &&
        bytes.readUInt32BE(16) > 0 &&
        bytes.readUInt32BE(20) > 0
      );
    case VisualFormat.PDF:
      return (
        bytes.subarray(0, 5).toString('latin1') === '%PDF-' &&
        bytes.subarray(-1024).includes('%%EOF')
      );
    case VisualFormat.SVG: {
      const text = bytes.toString('utf8');
      return (
        text.startsWith('<svg') &&
        text.includes('viewBox=') &&
        text.includes('<path') &&
        text.trimEnd().endsWith('</svg>') &&
        !SVG_FORBIDDEN.test(text)
      );
    }
  }
}
