// src/renderer/studio/svgfix.ts
//
// Affinity ignores preserveAspectRatio on pictures, so logos came in stretched to
// their boxes. This works out each picture's real fitted size from its PNG header
// and writes it out exactly (preserveAspectRatio="none"), clipping "slice" pictures
// to their box. Browsers draw the result the same as before.

const sizes = new Map<string, [number, number] | null>();

/** Width and height of a base64 PNG data URL (read from its header). */
function pngSize(href: string): [number, number] | null {
  const pre = 'data:image/png;base64,';
  if (!href.startsWith(pre)) return null;
  const key = href.slice(pre.length, pre.length + 48);
  if (sizes.has(key)) return sizes.get(key)!;
  let out: [number, number] | null = null;
  try {
    const b = atob(key.slice(0, 32));
    const u = (i: number) => ((b.charCodeAt(i) << 24) | (b.charCodeAt(i + 1) << 16) | (b.charCodeAt(i + 2) << 8) | b.charCodeAt(i + 3)) >>> 0;
    if (b.charCodeAt(1) === 0x50 && b.charCodeAt(2) === 0x4e && b.charCodeAt(3) === 0x47) out = [u(16), u(20)];
  } catch {
    out = null;
  }
  sizes.set(key, out && out[0] > 0 && out[1] > 0 ? out : null);
  return sizes.get(key)!;
}

let clipN = 0;
const num = (s: string | undefined, d = 0) => (s === undefined ? d : Number(s));
const r1 = (n: number) => Math.round(n * 10) / 10;

export function fixImages(svg: string): string {
  return svg.replace(/<image\b([^>]*?)\/>/g, (tag, attrs: string) => {
    const get = (n: string) => new RegExp(`\\s${n}="([^"]*)"`).exec(attrs)?.[1];
    const par = get('preserveAspectRatio') || 'xMidYMid meet';
    if (par === 'none') return tag;
    const href = get('xlink:href') || get('href') || '';
    const size = pngSize(href);
    if (!size) return tag;
    const x = num(get('x')), y = num(get('y')), w = num(get('width')), h = num(get('height'));
    if (!(w > 0 && h > 0)) return tag;
    const [iw, ih] = size;
    const [align, mode] = par.split(/\s+/);
    const slice = mode === 'slice';
    const s = slice ? Math.max(w / iw, h / ih) : Math.min(w / iw, h / ih);
    const rw = iw * s, rh = ih * s;
    const ax = /xMin/.test(align) ? 0 : /xMax/.test(align) ? 1 : 0.5;
    const ay = /YMin/.test(align) ? 0 : /YMax/.test(align) ? 1 : 0.5;
    const rx = x + (w - rw) * ax, ry = y + (h - rh) * ay;
    const rest = attrs.replace(/\s(x|y|width|height|preserveAspectRatio)="[^"]*"/g, '');
    const img = `<image x="${r1(rx)}" y="${r1(ry)}" width="${r1(rw)}" height="${r1(rh)}" preserveAspectRatio="none"${rest}/>`;
    if (!slice || (rw <= w + 0.5 && rh <= h + 0.5)) return img;
    const id = `ifit${++clipN}`;
    return `<g clip-path="url(#${id})"><clipPath id="${id}"><rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="${r1(h)}"/></clipPath>${img}</g>`;
  });
}
