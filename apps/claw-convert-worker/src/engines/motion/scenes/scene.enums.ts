export enum ScriptKind {
  LATIN = 'latin',
  ARABIC = 'arabic',
  HEBREW = 'hebrew',
  INDIC = 'indic',
  THAI = 'thai',
  HAN = 'han',
  KANA = 'kana',
  HANGUL = 'hangul',
  EMOJI = 'emoji',
  COMMON = 'common',
  OTHER = 'other',
}

export enum TextAlign {
  START = 'start',
  CENTER = 'center',
  END = 'end',
}

export enum SceneLayerRole {
  TEXT = 'text',
  SHAPE = 'shape',
  CHART = 'chart',
}

export enum SceneWarning {
  TEXT_SHRUNK = 'text-shrunk',
  TEXT_CUT = 'text-cut',
  ITEMS_CUT = 'items-cut',
  PICTURE_MISSING = 'picture-missing',
  CHART_EMPTY = 'chart-empty',
  CHART_CUT = 'chart-cut',
  MIXED_SCRIPT = 'mixed-script',
}

export enum PictureFit {
  COVER = 'cover',
  CONTAIN = 'contain',
}

export enum SceneDecor {
  CORNER_BAR = 'corner-bar',
  SLAB = 'slab',
  GLOW = 'glow',
  RULE_FRAME = 'rule-frame',
  GRID_GLOW = 'grid-glow',
  LETTERBOX = 'letterbox',
}

export enum ChartKind {
  BAR = 'bar',
  LINE = 'line',
  PIE = 'pie',
}

/**
 * The built-in illustrations, drawn by this worker (our own vectors, no third-party art). A scene names one with
 * `icon`, else one is chosen from its words. The order breaks a tie: the particular comes before the general.
 */
export enum ArtName {
  RAIN = 'rain',
  VAPOR = 'evaporation',
  SNOW = 'snow',
  STORM = 'storm',
  CLOUD = 'cloud',
  PLANT = 'plant',
  TREE = 'tree',
  SUN = 'sun',
  WATER = 'water',
  MOUNTAIN = 'mountain',
  FIRE = 'fire',
  NIGHT = 'night',
  ROCKET = 'rocket',
  HEART = 'heart',
  MONEY = 'money',
  GEAR = 'gear',
  IDEA = 'idea',
  BOOK = 'book',
  CITY = 'city',
  PEOPLE = 'people',
  CLOCK = 'clock',
  PHONE = 'phone',
  SHIELD = 'shield',
  FOOD = 'food',
  CAR = 'car',
  GROWTH = 'growth',
  GLOBE = 'globe',
}

/** How one piece of an illustration moves while the scene plays. */
export enum ArtMotion {
  STILL = 'still',
  BOB = 'bob',
  DRIFT = 'drift',
  SPIN = 'spin',
  SWAY = 'sway',
  PULSE = 'pulse',
  /** A repeating strip that scrolls down (rain), up (vapour) or sideways (waves). */
  FALL = 'fall',
  RISE = 'rise',
  FLOW = 'flow',
}
