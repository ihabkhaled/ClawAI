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
