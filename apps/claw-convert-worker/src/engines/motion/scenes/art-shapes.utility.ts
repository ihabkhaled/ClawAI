/** Small vector shapes of our own, in the 400 by 400 space of the illustrations. */
function n(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function disc(x: number, y: number, r: number, fill: string, extra = ''): string {
  return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}"${extra === '' ? '' : ` ${extra}`}/>`;
}

export function block(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  rx = 0,
  extra = '',
): string {
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" rx="${n(rx)}" fill="${fill}"${extra === '' ? '' : ` ${extra}`}/>`;
}

export function shape(d: string, fill: string, extra = ''): string {
  return `<path d="${d}" fill="${fill}"${extra === '' ? '' : ` ${extra}`}/>`;
}

export function line(d: string, colour: string, width: number, extra = ''): string {
  return `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${n(width)}" stroke-linecap="round" stroke-linejoin="round"${extra === '' ? '' : ` ${extra}`}/>`;
}

/** A soft cloud centred on `x, y`, about 160 wide at size 1. */
export function cloud(x: number, y: number, size: number, fill: string): string {
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size)})">${disc(-45, 8, 30, fill)}${disc(-8, -12, 42, fill)}${disc(36, 0, 34, fill)}${block(-72, 6, 140, 34, fill, 17)}</g>`;
}

export function drop(x: number, y: number, size: number, fill: string): string {
  return shape(
    `M${n(x)} ${n(y - size * 1.8)}C${n(x + size)} ${n(y - size * 0.4)} ${n(x + size)} ${n(y)} ${n(x + size)} ${n(y)}A${n(size)} ${n(size)} 0 1 1 ${n(x - size)} ${n(y)}C${n(x - size)} ${n(y)} ${n(x - size)} ${n(y - size * 0.4)} ${n(x)} ${n(y - size * 1.8)}Z`,
    fill,
  );
}

export function star(x: number, y: number, r: number, fill: string): string {
  return shape(
    `M${n(x)} ${n(y - r)}Q${n(x)} ${n(y)} ${n(x + r)} ${n(y)}Q${n(x)} ${n(y)} ${n(x)} ${n(y + r)}Q${n(x)} ${n(y)} ${n(x - r)} ${n(y)}Q${n(x)} ${n(y)} ${n(x)} ${n(y - r)}Z`,
    fill,
  );
}

export function sunRays(x: number, y: number, inner: number, outer: number): string {
  return Array.from({ length: 12 }, (_unused, index) => {
    const angle = (index * Math.PI) / 6;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    return line(
      `M${n(x + cos * inner)} ${n(y + sin * inner)}L${n(x + cos * outer)} ${n(y + sin * outer)}`,
      '#FFB21A',
      10,
    );
  }).join('');
}

export function gear(x: number, y: number, r: number, fill: string, hub: string): string {
  const teeth = Array.from(
    { length: 10 },
    (_unused, index) =>
      `<rect x="${n(x - r * 0.16)}" y="${n(y - r * 1.25)}" width="${n(r * 0.32)}" height="${n(r * 0.4)}" rx="${n(r * 0.06)}" fill="${fill}" transform="rotate(${String(index * 36)} ${n(x)} ${n(y)})"/>`,
  ).join('');
  return `${teeth}${disc(x, y, r, fill)}${disc(x, y, r * 0.42, hub)}`;
}

/** A heart about `size` wide. */
export function heart(x: number, y: number, size: number, fill: string): string {
  return shape(
    `M${n(x)} ${n(y + size * 0.42)}C${n(x - size * 0.8)} ${n(y - size * 0.1)} ${n(x - size * 0.45)} ${n(y - size * 0.62)} ${n(x)} ${n(y - size * 0.2)}C${n(x + size * 0.45)} ${n(y - size * 0.62)} ${n(x + size * 0.8)} ${n(y - size * 0.1)} ${n(x)} ${n(y + size * 0.42)}Z`,
    fill,
  );
}

export function person(x: number, y: number, size: number, body: string): string {
  return `${disc(x, y - size * 0.9, size * 0.42, '#F2C29B')}${shape(
    `M${n(x - size * 0.65)} ${n(y + size * 0.9)}V${n(y)}a${n(size * 0.65)} ${n(size * 0.55)} 0 0 1 ${n(size * 1.3)} 0V${n(y + size * 0.9)}Z`,
    body,
  )}`;
}
