import { GRID_STEP_UNITS, MAX_GRID_LINES } from './scene-internal.constants';
import { SCRIM_COLOUR } from './scene.constants';
import { SceneDecor, SceneLayerRole } from './scene.enums';
import type { Box, Decor, DrawContext, SceneLayer } from './scene.types';
import { circle, fmt, makeLayer, rectangle } from './scene-layout.utility';

function gradient(ctx: DrawContext): string {
  const { backgroundFrom, backgroundTo } = ctx.palette;
  return `<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${backgroundFrom}"/><stop offset="1" stop-color="${backgroundTo}"/></linearGradient>`;
}

function glow(id: string, colour: string, opacity: number): string {
  return `<radialGradient id="${id}" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${colour}" stop-opacity="${fmt(opacity)}"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient>`;
}

function gridLines(ctx: DrawContext): string {
  const { width, height, unit } = ctx.frame;
  const step = GRID_STEP_UNITS * unit;
  const stroke = `stroke="${ctx.palette.accent}" stroke-opacity="0.09" stroke-width="${fmt(unit * 0.15)}"`;
  const lines: string[] = [];
  for (let x = step; x < width && lines.length < MAX_GRID_LINES; x += step) {
    lines.push(`<line x1="${fmt(x)}" y1="0" x2="${fmt(x)}" y2="${fmt(height)}" ${stroke}/>`);
  }
  for (let y = step; y < height && lines.length < 2 * MAX_GRID_LINES; y += step) {
    lines.push(`<line x1="0" y1="${fmt(y)}" x2="${fmt(width)}" y2="${fmt(y)}" ${stroke}/>`);
  }
  return lines.join('');
}

/** The decoration of a style: what is tied to the frame's edges stays, what is only light and pattern can drift. */
function decorOf(ctx: DrawContext): Decor {
  const { width, height, unit, margin } = ctx.frame;
  const { palette } = ctx;
  const second = palette.series[1] ?? palette.accent;
  switch (palette.decor) {
    case SceneDecor.CORNER_BAR: {
      const barX = ctx.rtl ? width - margin - unit * 14 : margin;
      return {
        fixed: {
          defs: '',
          body: rectangle(
            { x: barX, y: 0, width: unit * 14, height: unit * 1.3 },
            0,
            palette.accent,
          ),
        },
        ambient: {
          defs: '',
          body: circle(
            ctx.rtl ? 0 : width,
            height,
            unit * 30,
            palette.accent,
            'fill-opacity="0.06"',
          ),
        },
      };
    }
    case SceneDecor.SLAB:
      return {
        fixed: {
          defs: '',
          body: rectangle(
            { x: 0, y: height - unit * 2.4, width, height: unit * 2.4 },
            0,
            palette.accent,
          ),
        },
        ambient: {
          defs: '',
          body: `<polygon points="${fmt(width * 0.78)},0 ${fmt(width)},0 ${fmt(width)},${fmt(height * 0.5)}" fill="${palette.accent}" fill-opacity="0.07"/>`,
        },
      };
    case SceneDecor.GLOW:
      return {
        fixed: { body: '', defs: '' },
        ambient: {
          defs: glow('glow', palette.accent, 0.28),
          body: `<ellipse cx="${fmt(width * 0.5)}" cy="${fmt(height * 0.05)}" rx="${fmt(width * 0.6)}" ry="${fmt(height * 0.55)}" fill="url(#glow)"/>`,
        },
      };
    case SceneDecor.RULE_FRAME:
      return {
        fixed: {
          defs: '',
          body:
            rectangle(
              {
                x: unit * 2.2,
                y: unit * 2.2,
                width: width - unit * 4.4,
                height: height - unit * 4.4,
              },
              0,
              'none',
              `stroke="${palette.muted}" stroke-opacity="0.55" stroke-width="${fmt(unit * 0.25)}"`,
            ) +
            rectangle(
              {
                x: unit * 3.1,
                y: unit * 3.1,
                width: width - unit * 6.2,
                height: height - unit * 6.2,
              },
              0,
              'none',
              `stroke="${palette.muted}" stroke-opacity="0.3" stroke-width="${fmt(unit * 0.12)}"`,
            ),
        },
        ambient: null,
      };
    case SceneDecor.GRID_GLOW:
      return {
        fixed: { body: '', defs: '' },
        ambient: {
          defs: glow('glow', second, 0.3),
          body: `${gridLines(ctx)}<ellipse cx="${fmt(width * 0.5)}" cy="${fmt(height)}" rx="${fmt(width * 0.7)}" ry="${fmt(height * 0.5)}" fill="url(#glow)"/>`,
        },
      };
    case SceneDecor.LETTERBOX: {
      const bar = height * 0.06;
      return {
        fixed: {
          defs: `<radialGradient id="vignette" cx="0.5" cy="0.5" r="0.75"><stop offset="0.55" stop-color="${SCRIM_COLOUR}" stop-opacity="0"/><stop offset="1" stop-color="${SCRIM_COLOUR}" stop-opacity="0.55"/></radialGradient>`,
          body: `<rect width="${fmt(width)}" height="${fmt(height)}" fill="url(#vignette)"/>${rectangle({ x: 0, y: 0, width, height: bar }, 0, SCRIM_COLOUR)}${rectangle({ x: 0, y: height - bar, width, height: bar }, 0, SCRIM_COLOUR)}`,
        },
        ambient: null,
      };
    }
  }
}

/** The one opaque layer under everything: the style's colours and the decoration tied to the frame. */
export function drawBackground(ctx: DrawContext): SceneLayer {
  const { width, height } = ctx.frame;
  const { fixed } = decorOf(ctx);
  const box: Box = { x: 0, y: 0, width, height };
  return makeLayer(
    ctx,
    'background',
    SceneLayerRole.SHAPE,
    box,
    `<rect width="${fmt(width)}" height="${fmt(height)}" fill="url(#bg)"/>${fixed.body}`,
    gradient(ctx) + fixed.defs,
  );
}

/** Soft light and pattern over the background that the compositor may drift slowly; null when the style has none. */
export function drawAmbient(ctx: DrawContext): SceneLayer | null {
  const { ambient } = decorOf(ctx);
  if (ambient === null) {
    return null;
  }
  const { width, height } = ctx.frame;
  return makeLayer(
    ctx,
    'ambient',
    SceneLayerRole.SHAPE,
    { x: 0, y: 0, width, height },
    ambient.body,
    ambient.defs,
  );
}

/** A dark fade over the top or bottom of a picture so words stay readable on any photo. */
export function drawScrim(
  ctx: DrawContext,
  edge: 'top' | 'bottom',
  share: number,
  id = 'scrim',
): SceneLayer {
  const { width, height } = ctx.frame;
  const band = height * share;
  const y = edge === 'top' ? 0 : height - band;
  const [from, to] = edge === 'top' ? ['0.82', '0'] : ['0', '0.82'];
  const box: Box = { x: 0, y, width, height: band };
  return makeLayer(
    ctx,
    id,
    SceneLayerRole.SHAPE,
    box,
    `<rect x="0" y="${fmt(y)}" width="${fmt(width)}" height="${fmt(band)}" fill="url(#scrim)"/>`,
    `<linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${SCRIM_COLOUR}" stop-opacity="${from}"/><stop offset="1" stop-color="${SCRIM_COLOUR}" stop-opacity="${to}"/></linearGradient>`,
  );
}
