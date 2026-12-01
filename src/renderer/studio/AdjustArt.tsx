// src/renderer/studio/AdjustArt.tsx
//
// "Adjust art" on a graphic's preview: click a character, drag to move it in its box, scroll to
// zoom. The preview follows straight away (the picture in the SVG is shifted / scaled), and when
// you let go it's saved to that character's face in faces.json, so every graphic uses it from now
// on (like Face mode, but where you can see it). framedArt (kit.ts) tags each character with
// data-rel (its faces.json key) and data-box (its box), which is how a click finds it.
import { useEffect, useMemo, useRef, useState } from 'react';
import { notifyError } from '../lib/app-context';

export interface ArtMark {
  rel: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A move / zoom not saved yet: nudge units (box widths / heights) and a zoom factor. */
export interface ArtDelta {
  rel: string;
  dx: number;
  dy: number;
  q: number;
}

const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** Every tagged character box on a page (1920×1080 units). */
export function artMarks(svg: string): ArtMark[] {
  const out: ArtMark[] = [];
  const seen = new Set<string>();
  const re = /<rect data-rel="([^"]*)" data-box="([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    const key = m.slice(1).join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ rel: unesc(m[1]), x: +m[2], y: +m[3], w: +m[4], h: +m[5] });
  }
  return out;
}

/** The page with one character's pictures moved / zoomed by the unsaved change. */
export function patchSvg(svg: string, d: ArtDelta): string {
  return svg.replace(/<image\b[^>]*?\bdata-rel="([^"]*)"[^>]*?\/>/g, (tag, r: string) => {
    if (unesc(r) !== d.rel) return tag;
    const num = (n: string) => Number(new RegExp(`\\s${n}="([-\\d.]+)"`).exec(tag)?.[1]);
    const box = (/data-box="([^"]+)"/.exec(tag)?.[1] || '').split(',').map(Number);
    if (box.length !== 4 || box.some((v) => !isFinite(v))) return tag;
    const [bx, by, bw, bh] = box;
    const ax = Number(/data-ax="([^"]+)"/.exec(tag)?.[1] ?? 0.5);
    let x = num('x');
    let y = num('y');
    let w = num('width');
    let h = num('height');
    if (![x, y, w, h].every(isFinite)) return tag;
    // zoom around where the face sits in the box, then move
    const px = bx + ax * bw;
    const py = by + 0.45 * bh;
    x = px - (px - x) * d.q;
    y = py - (py - y) * d.q;
    w *= d.q;
    h *= d.q;
    x -= d.dx * bw;
    y -= d.dy * bh;
    const f = (v: number) => (Math.round(v * 10) / 10).toString();
    return tag
      .replace(/\sx="[^"]*"/, ` x="${f(x)}"`)
      .replace(/\sy="[^"]*"/, ` y="${f(y)}"`)
      .replace(/\swidth="[^"]*"/, ` width="${f(w)}"`)
      .replace(/\sheight="[^"]*"/, ` height="${f(h)}"`);
  });
}

/** The character under a point: the smallest box holding it, nearest its middle on a tie. */
function hit(marks: ArtMark[], sx: number, sy: number): ArtMark | null {
  const inside = marks.filter((m) => sx >= m.x && sx <= m.x + m.w && sy >= m.y && sy <= m.y + m.h);
  if (!inside.length) return null;
  const score = (m: ArtMark) => m.w * m.h + Math.hypot(sx - (m.x + m.w / 2), sy - (m.y + m.h / 2)) * 40;
  return inside.sort((a, b) => score(a) - score(b))[0];
}

export interface AdjustLayerProps {
  marks: ArtMark[];
  delta: ArtDelta | null;
  setDelta: (d: ArtDelta | null) => void;
  /** Save the change (to faces.json); resolves when saved. */
  commit: (d: ArtDelta) => Promise<void>;
  /** Page size in SVG units. */
  width?: number;
  height?: number;
}

/** The clickable layer over the preview picture. */
export function AdjustLayer({ marks, delta, setDelta, commit, width = 1920, height = 1080 }: AdjustLayerProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<ArtMark | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const drag = useRef<{ mark: ArtMark; sx: number; sy: number; base: ArtDelta; moved: boolean } | null>(null);
  const wheelTimer = useRef<number | undefined>(undefined);
  const deltaRef = useRef(delta);
  deltaRef.current = delta;

  const toSvg = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return { sx: ((e.clientX - r.left) / r.width) * width, sy: ((e.clientY - r.top) / r.height) * height };
  };
  const baseFor = (rel: string): ArtDelta => (deltaRef.current && deltaRef.current.rel === rel ? deltaRef.current : { rel, dx: 0, dy: 0, q: 1 });
  const save = (d: ArtDelta | null) => {
    if (!d || (Math.abs(d.dx) < 0.002 && Math.abs(d.dy) < 0.002 && Math.abs(d.q - 1) < 0.002)) return;
    void commit(d).catch((e) => notifyError(e, 'Could not save the framing'));
  };

  // Scroll to zoom (a native listener, so the page doesn't scroll at the same time).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const { sx, sy } = toSvg(e);
      const m = hit(marks, sx, sy);
      if (!m) return;
      e.preventDefault();
      setSel(m.rel);
      const cur = deltaRef.current && deltaRef.current.rel !== m.rel ? null : deltaRef.current;
      if (deltaRef.current && deltaRef.current.rel !== m.rel) save(deltaRef.current);
      const b = cur || { rel: m.rel, dx: 0, dy: 0, q: 1 };
      const k = e.deltaY < 0 ? (e.shiftKey ? 1.1 : 1.03) : 1 / (e.shiftKey ? 1.1 : 1.03);
      const next = { ...b, q: b.q * k };
      setDelta(next);
      window.clearTimeout(wheelTimer.current);
      wheelTimer.current = window.setTimeout(() => save(deltaRef.current), 450);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  // Arrow keys nudge the selected character (Shift = more).
  useEffect(() => {
    if (!sel) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea')) return;
      if (e.key === 'Escape') return setSel(null);
      const step = e.shiftKey ? 0.05 : 0.01;
      const mv: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      const v = mv[e.key];
      if (!v) return;
      e.preventDefault();
      const b = baseFor(sel);
      setDelta({ ...b, dx: b.dx + v[0], dy: b.dy + v[1] });
      window.clearTimeout(wheelTimer.current);
      wheelTimer.current = window.setTimeout(() => save(deltaRef.current), 450);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const selBoxes = useMemo(() => (sel ? marks.filter((m) => m.rel === sel) : []), [marks, sel]);
  const pct = (m: ArtMark) => ({ left: `${(m.x / width) * 100}%`, top: `${(m.y / height) * 100}%`, width: `${(m.w / width) * 100}%`, height: `${(m.h / height) * 100}%` });

  return (
    <div
      ref={ref}
      style={{ position: 'absolute', inset: 0, cursor: hover ? (drag.current ? 'grabbing' : 'grab') : 'default', touchAction: 'none' }}
      onPointerDown={(e) => {
        const { sx, sy } = toSvg(e);
        const m = hit(marks, sx, sy);
        if (!m) {
          setSel(null);
          return;
        }
        if (deltaRef.current && deltaRef.current.rel !== m.rel) save(deltaRef.current);
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setSel(m.rel);
        drag.current = { mark: m, sx, sy, base: baseFor(m.rel), moved: false };
      }}
      onPointerMove={(e) => {
        const { sx, sy } = toSvg(e);
        const d = drag.current;
        if (!d) {
          setHover(hit(marks, sx, sy));
          return;
        }
        const ddx = -(sx - d.sx) / d.mark.w;
        const ddy = -(sy - d.sy) / d.mark.h;
        if (Math.abs(sx - d.sx) + Math.abs(sy - d.sy) > 2) d.moved = true;
        setDelta({ ...d.base, dx: d.base.dx + ddx, dy: d.base.dy + ddy });
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (d?.moved) save(deltaRef.current);
      }}
      onPointerLeave={() => setHover(null)}
    >
      {hover && hover.rel !== sel && <div style={{ position: 'absolute', ...pct(hover), outline: '2px dashed rgba(255,212,59,0.8)', pointerEvents: 'none' }} />}
      {selBoxes.map((m, i) => (
        <div key={i} style={{ position: 'absolute', ...pct(m), outline: '2px solid #ffd43b', boxShadow: '0 0 0 1px rgba(0,0,0,0.6)', pointerEvents: 'none' }} />
      ))}
    </div>
  );
}
