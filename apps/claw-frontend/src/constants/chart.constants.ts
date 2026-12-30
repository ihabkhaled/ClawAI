/** Chart series colours: theme tokens only, so dark mode follows the theme. */
export const CHART_COLORS: readonly string[] = [
  'hsl(var(--primary))',
  'hsl(var(--success))',
  'hsl(var(--warning))',
  'hsl(var(--destructive))',
  'hsl(var(--muted-foreground))',
];

export const CHART_WIDTH = 640;
export const CHART_HEIGHT = 220;
export const CHART_PADDING = 28;
// invariant(math): SVG drawing geometry of the picture, not a business number.
export const DONUT_SIZE = 160;
export const DONUT_RADIUS = 60;
export const DONUT_STROKE = 26;
// invariant(math): SVG drawing geometry of the picture, not a business number.
export const MAX_X_LABELS = 6;
export const CHART_PRIMARY_COLOR = 'hsl(var(--primary))';
