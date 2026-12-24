export enum FileOpType {
  PAGES = 'pages',
  REORDER = 'reorder',
  SPLIT = 'split',
  ROTATE = 'rotate',
  MERGE = 'merge',
  TRIM = 'trim',
  RESIZE = 'resize',
  CROP = 'crop',
  COMPRESS = 'compress',
  VOLUME = 'volume',
  SPEED = 'speed',
  MUTE = 'mute',
  FRAMES = 'frames',
  ENTRIES = 'entries',
  COLUMNS = 'columns',
  SHEETS = 'sheets',
  FILTER = 'filter',
  SORT = 'sort',
  DEDUPE = 'dedupe',
  TRANSLATE = 'translate',
  COMPARE = 'compare',
  MAIL_MERGE = 'mail_merge',
  PASSWORD = 'password',
  METADATA = 'metadata',
  PAGE_NUMBERS = 'page_numbers',
  WATERMARK = 'watermark',
}

export enum FileResizeFit {
  CONTAIN = 'contain',
  COVER = 'cover',
  STRETCH = 'stretch',
}

export enum FileQuality {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
}

export enum FileFilterComparator {
  EQUALS = 'eq',
  NOT_EQUALS = 'ne',
  GREATER = 'gt',
  LESS = 'lt',
  CONTAINS = 'contains',
}

export enum FilePasswordMode {
  ADD = 'add',
  REMOVE = 'remove',
}
