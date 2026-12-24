import { MOTION_FPS, MOTION_HEIGHTS, MOTION_SHAPES } from '../motion/motion.constants';

/** One list for both video engines: the drawn video and the joined one offer the same shapes, heights and rates. */
export const ASSEMBLE_SHAPES = MOTION_SHAPES;
/** The short side of the picture, like every "Np" in the file studio: 9:16 at 720 is 720 wide and 1280 high. */
export const ASSEMBLE_HEIGHTS = MOTION_HEIGHTS;
export const ASSEMBLE_FPS = MOTION_FPS;

// invariant(security): an asset id is a label that is matched to an input name, never a path or an argument
export const ASSET_ID_PATTERN = /^[\w-]{1,64}$/u;
// invariant(security): the largest spec document the engine reads; the longest legal one (every caption at its longest) is smaller
export const ASSEMBLE_SPEC_MAX_BYTES = 4_194_304;
// invariant(security): one hour; a start inside a clip is a number, and an absurd one is refused before any file is opened
export const ASSEMBLE_MAX_TRIM_MS = 3_600_000;
