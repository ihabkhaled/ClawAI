import type { Storyboard } from '../../video-director';

/** One shot or drawn scene, as far as its length goes. */
export interface TimedPart {
  seconds: number;
  say?: string;
}

/** The storyboard after fitting, and the seconds it really adds up to. */
export interface FittedStoryboard {
  storyboard: Storyboard;
  seconds: number;
}

/** One part while its length is being moved; `floor` is the shortest it may become. */
export interface PartLength {
  part: TimedPart;
  seconds: number;
  floor: number;
}
