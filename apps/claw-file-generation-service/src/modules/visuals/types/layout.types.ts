import type { NodeShape } from '../enums/visual.enum';
import type { BoxArea } from './visual.types';

export type FlowNodeBox = BoxArea & {
  id: string;
  label: string;
  shape: NodeShape;
  rank: number;
  /** Space kept free on both sides, for an arrow from the box to itself. */
  margin: number;
  /** The least space it takes in its row, so the labels of its arrows stay apart. */
  room: number;
};

/** `lane` of `lanes` arrows between the same two boxes. */
export type FlowRoute = {
  chain: FlowNodeBox[];
  reversed: boolean;
  label: string | undefined;
  lane: number;
  lanes: number;
};

export type MindPlaced = {
  label: string;
  color: string;
  depth: number;
  width: number;
  height: number;
  span: number;
  children: MindPlaced[];
};

/** Round numbers around the data, and the lines drawn at them. */
export type AxisScale = { min: number; max: number; ticks: number[] };

export type ChartFrame = BoxArea & AxisScale & { across: AxisScale | null };

export type MindSide = { list: MindPlaced[]; span: number; direction: number };
