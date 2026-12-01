// src/renderer/studio/affinityfonts.ts
//
// Affinity ignores font-weight and font-style when it opens an SVG, so heavy
// text (Montserrat 800/900) came in Regular. It does find a font by its
// PostScript name ("Montserrat-ExtraBold"), so the SVG you save for Affinity
// puts that name first on every text and tspan, followed by the usual family
// list (browsers skip the name they don't know and use the weight as before).
// Checked in Affinity with the static fonts from your Font folder installed.

type Face = (weight: number, italic: boolean) => string;

const WEIGHTS: Array<[number, string]> = [
  [100, 'Thin'],
  [200, 'ExtraLight'],
  [300, 'Light'],
  [400, 'Regular'],
  [500, 'Medium'],
  [600, 'SemiBold'],
  [700, 'Bold'],
  [800, 'ExtraBold'],
  [900, 'Black'],
];
const weightName = (w: number) => WEIGHTS.reduce((best, cur) => (Math.abs(cur[0] - w) < Math.abs(best[0] - w) ? cur : best))[1];
/** "Montserrat" + 800 + italic -> "Montserrat-ExtraBoldItalic" (Regular italic is just "-Italic"). */
const family = (base: string, italics = true): Face => (w, it) => {
  const n = weightName(w);
  if (it && italics) return `${base}-${n === 'Regular' ? '' : n}Italic`;
  return `${base}-${n}`;
};
const single = (name: string): Face => () => name;

/** The theme fonts, by family name as the graphics write it (lower case). */
const FACES: Record<string, Face> = {
  montserrat: family('Montserrat'),
  'roboto slab': family('RobotoSlab', false),
  'exo 2': family('Exo2'),
  inter: family('Inter18pt'),
  'open sans': single('OpenSans-Bold'),
  'bebas neue': single('BebasNeue-Regular'),
  anton: single('Anton-Regular'),
  marcellus: single('Marcellus-Regular'),
  'barlow condensed': single('BarlowCondensed-ExtraBoldItalic'),
  'hiragino kaku gothic pron': (w) => (w >= 600 ? 'HiraKakuProN-W6' : 'HiraKakuProN-W3'),
  'passion one': (w) => (w >= 900 ? 'PassionOne-Black' : w >= 700 ? 'PassionOne-Bold' : 'PassionOne-Regular'),
};

const attr = (attrs: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(attrs)?.[1];
const firstFamily = (list: string) =>
  list
    .split(',')[0]
    .replace(/&quot;|&#39;|['"]/g, '')
    .trim()
    .toLowerCase();
const toWeight = (v: string | undefined, inherit: number) => (v === undefined ? inherit : v === 'bold' ? 700 : v === 'normal' ? 400 : Number(v) || inherit);

export function affinityFonts(svg: string): string {
  const stack: Array<{ list: string; weight: number; italic: boolean; ps: string }> = [];
  return svg.replace(/<(\/?)(text|tspan)\b([^>]*?)(\/?)>/g, (tag, close: string, name: string, attrs: string, selfClose: string) => {
    if (close) {
      stack.pop();
      return tag;
    }
    const parent = stack[stack.length - 1] || { list: '', weight: 400, italic: false, ps: '' };
    const own = attr(attrs, 'font-family');
    // A list we already rewrote starts with the PostScript name: read the family after it.
    const list = own !== undefined ? own.replace(/^[A-Za-z0-9]+-[A-Za-z0-9]+,\s*/, '') : parent.list;
    const weight = toWeight(attr(attrs, 'font-weight'), parent.weight);
    const style = attr(attrs, 'font-style');
    const italic = style === undefined ? parent.italic : style === 'italic' || style === 'oblique';
    const face = FACES[firstFamily(list)];
    const ps = face ? face(weight, italic) : '';
    const entry = { list, weight, italic, ps };
    if (!selfClose) stack.push(entry);
    if (!ps || (name === 'tspan' && own === undefined && ps === parent.ps)) return tag;
    const value = `${ps}, ${list}`;
    const next = own !== undefined ? attrs.replace(/\sfont-family="[^"]*"/, ` font-family="${value}"`) : `${attrs} font-family="${value}"`;
    return `<${name}${next}${selfClose}>`;
  });
}
