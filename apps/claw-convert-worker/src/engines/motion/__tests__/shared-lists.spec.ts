import {
  ASSEMBLE_FPS,
  ASSEMBLE_HEIGHTS,
  ASSEMBLE_SHAPES,
  MOTION_FPS,
  MOTION_HEIGHTS,
  MOTION_MOVES,
  MOTION_SCENE_KINDS,
  MOTION_SHAPES,
  MOTION_STYLE_IDS,
  MotionMove,
  MotionSceneKind,
  MotionShape,
  MotionStyle,
} from '@claw/shared-convert';
import { describe, expect, it } from 'vitest';

import { MOVE_TRANSITIONS, SHAPE_RATIOS } from '../motion.constants';
import { KIND_DRAWERS, SCENE_KINDS, SCENE_SHAPES, SCENE_STYLES } from '../scenes';
import { SCENE_PALETTES } from '../scenes/scene-styles.constants';
import { MOTION_STYLES, MotionStyleId, MotionMove as StyleMove } from '../styles';

const sorted = (values: Iterable<string>): string[] => [...values].sort();

describe('the one list of styles, scene kinds, shapes, moves and heights', () => {
  it('has one list of styles, and every place that keeps a table has exactly those', () => {
    expect(sorted(MOTION_STYLE_IDS)).toEqual(sorted(Object.values(MotionStyle)));
    expect(sorted(Object.values(MotionStyleId))).toEqual(sorted(MOTION_STYLE_IDS));
    expect(sorted(Object.keys(MOTION_STYLES))).toEqual(sorted(MOTION_STYLE_IDS));
    expect(sorted(SCENE_PALETTES.keys())).toEqual(sorted(MOTION_STYLE_IDS));
    expect(SCENE_STYLES).toBe(MOTION_STYLE_IDS);
  });

  it('has one list of scene kinds, and a drawer for each', () => {
    expect(sorted(MOTION_SCENE_KINDS)).toEqual(sorted(Object.values(MotionSceneKind)));
    expect(sorted(KIND_DRAWERS.keys())).toEqual(sorted(MOTION_SCENE_KINDS));
    expect(SCENE_KINDS).toBe(MOTION_SCENE_KINDS);
  });

  it('has one list of shapes, with a size ratio for each', () => {
    expect(sorted(MOTION_SHAPES)).toEqual(sorted(Object.values(MotionShape)));
    expect(sorted(SHAPE_RATIOS.keys())).toEqual(sorted(MOTION_SHAPES));
    expect(SCENE_SHAPES).toBe(MOTION_SHAPES);
    expect(ASSEMBLE_SHAPES).toBe(MOTION_SHAPES);
  });

  it('has one list of moves; the style table and the encoder know each', () => {
    expect(sorted(MOTION_MOVES)).toEqual(sorted(Object.values(MotionMove)));
    expect(sorted(Object.values(StyleMove))).toEqual(sorted(MOTION_MOVES));
    expect(sorted(MOVE_TRANSITIONS.keys())).toEqual(
      sorted(MOTION_MOVES.filter((move) => move !== 'none')),
    );
  });

  it('has one list of heights and frame rates for both video engines', () => {
    expect(ASSEMBLE_HEIGHTS).toBe(MOTION_HEIGHTS);
    expect(ASSEMBLE_FPS).toBe(MOTION_FPS);
  });
});
