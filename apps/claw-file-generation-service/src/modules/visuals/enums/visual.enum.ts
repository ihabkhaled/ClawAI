export enum VisualType {
  FLOWCHART = 'flowchart',
  MINDMAP = 'mindmap',
  TIMELINE = 'timeline',
  CHART = 'chart',
  BARCODE = 'barcode',
}

export enum ChartType {
  BAR = 'bar',
  STACKED_BAR = 'stacked_bar',
  LINE = 'line',
  AREA = 'area',
  PIE = 'pie',
  DONUT = 'donut',
  SCATTER = 'scatter',
}

export enum BarcodeFormat {
  EAN13 = 'ean13',
  EAN8 = 'ean8',
  UPCA = 'upca',
  CODE128 = 'code128',
}

export enum Aggregate {
  SUM = 'sum',
  AVG = 'avg',
  COUNT = 'count',
  MIN = 'min',
  MAX = 'max',
}

export enum VisualFormat {
  SVG = 'svg',
  PNG = 'png',
  PDF = 'pdf',
}

export enum NodeShape {
  BOX = 'box',
  ROUND = 'round',
  DIAMOND = 'diamond',
}

export enum FlowDirection {
  DOWN = 'down',
  ACROSS = 'across',
}

export enum DataOrigin {
  /** Numbers the user typed, pasted or attached. */
  USER = 'user',
  /** Numbers a model recalled or made up: the picture says so. */
  MODEL = 'model',
}

/** `check` value of a visual failure, carried in errorParams next to a FileErrorCode. */
export enum VisualCheck {
  SPEC = 'spec',
  NO_DATA = 'no_data',
  BAD_COLUMN = 'bad_column',
  PIE_NEGATIVE = 'pie_negative',
  PIE_SLICES = 'pie_slices',
  NODES = 'nodes',
  EDGES = 'edges',
  SERIES = 'series',
  POINTS = 'points',
  LABEL_CHARS = 'label_chars',
  SPEC_BYTES = 'spec_bytes',
  DATA_BYTES = 'data_bytes',
  ROWS = 'rows',
  PNG_SIZE = 'png_size',
  OUTPUT_BYTES = 'output_bytes',
  FORMAT_OFF = 'format_off',
  OUTPUT = 'output',
  RENDER = 'render',
  /** Text a barcode cannot hold, or a shop number whose check digit is wrong. */
  BARCODE = 'barcode',
}

export enum TextAlign {
  START = 'start',
  CENTER = 'center',
  END = 'end',
}

export enum ShapeKind {
  RECT = 'rect',
  ELLIPSE = 'ellipse',
  POLYGON = 'polygon',
  LINE = 'line',
  TEXT = 'text',
}
