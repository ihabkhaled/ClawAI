export enum MotionShape {
  Wide = '16:9',
  Tall = '9:16',
  Square = '1:1',
}

export enum MotionStyle {
  Clean = 'clean',
  Bold = 'bold',
  Night = 'night',
  Paper = 'paper',
  Neon = 'neon',
  Story = 'story',
}

export enum MotionSceneKind {
  Title = 'title',
  Text = 'text',
  Picture = 'picture',
  PictureText = 'picture-text',
  List = 'list',
  Quote = 'quote',
  Chart = 'chart',
  Number = 'number',
  Steps = 'steps',
  Compare = 'compare',
  Logo = 'logo',
  Clip = 'clip',
  End = 'end',
}

export enum MotionMove {
  None = 'none',
  Fade = 'fade',
  Slide = 'slide',
  Zoom = 'zoom',
  Wipe = 'wipe',
}

export enum MotionChartType {
  Bar = 'bar',
  Line = 'line',
  Pie = 'pie',
}

export enum MotionChangeCode {
  Parsed = 'parsed',
  UnknownFieldDropped = 'unknown-field-dropped',
  ValueReplaced = 'value-replaced',
  TextShortened = 'text-shortened',
  TextCleaned = 'text-cleaned',
  ItemsTrimmed = 'items-trimmed',
  AssetDropped = 'asset-dropped',
  SceneKindRepaired = 'scene-kind-repaired',
  SceneIdRepaired = 'scene-id-repaired',
  SceneDowngraded = 'scene-downgraded',
  SceneDropped = 'scene-dropped',
  SecondsAdjusted = 'seconds-adjusted',
  ChartRepaired = 'chart-repaired',
}
