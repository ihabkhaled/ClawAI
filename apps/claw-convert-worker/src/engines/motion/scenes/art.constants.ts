/* oxlint-disable security/detect-non-literal-regexp -- the words come from our own keyword table, never from a spec */
import { ART_KEYWORDS } from './art-keywords.constants';
import { SENSITIVE_WORDS } from './art-sensitive.constants';
import { wordPattern } from './art-words.utility';
import { ArtName } from './scene.enums';

export const SENSITIVE_MATCHER = new RegExp(
  SENSITIVE_WORDS.flatMap((words) => words.split('|'))
    .map(wordPattern)
    .join('|'),
  'u',
);

/**
 * Words set smaller than this beside the illustration (in frame units, about 17 pixels at 480p) are too small
 * to read on a phone: the illustration then gives its room back to them.
 */
// invariant(math): a readability floor of the drawing, not a price or a limit
export const ART_MIN_TEXT_UNITS = 3.6;

export const ART_NAMES: ReadonlySet<string> = new Set(Object.values(ArtName));

export const ART_MATCHERS: readonly (readonly [ArtName, RegExp])[] = [...ART_KEYWORDS].map(
  ([name, words]) => [name, new RegExp(words.split('|').map(wordPattern).join('|'), 'u')] as const,
);

/** How the space is shared between the words and the illustration. */
// invariant(math): the drawing is as large as it can be while a line of words keeps a readable width
export const ART_SPACE = {
  units: 400,
  headingWeight: 3,
  wideRatio: 1.15,
  wideShare: 0.42,
  tallShare: 0.38,
  squareShare: 0.42,
} as const;

// invariant(math): where an emoji sits on the 400 by 400 card, how far it floats and how long one float takes
export const EMOJI_CARD = {
  sky: ['#BFE4FF', '#EAF7FF'],
  ground: '<ellipse cx="200" cy="344" rx="112" ry="18" fill="#1B2350" fill-opacity="0.14"/>',
  box: [88, 76, 224, 224],
  bob: 10,
  periodSec: 3.2,
} as const;

// invariant(math): the illustrations are square
export const ART_ASPECT = 1;
export const ART_GAP_UNITS = 5;
// invariant(math): enough specks to be seen moving, few enough to stay a background
export const MOTE_COUNT = 26;
// invariant(math): a speck takes this long to cross the frame
export const MOTE_SECONDS = 16;
