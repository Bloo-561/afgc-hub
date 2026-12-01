// src/renderer/studio/LiveFace.tsx
//
// Live edit, from a character chip on the Top 8 page: a small Face mode that floats over
// the settings, so the face box you drag shows up on the Top 8 preview you're on (it saves
// a moment after you stop, and the preview reloads its art). Also switches which picture of
// the character the graphic uses (its default one, "background", "costume 2"…).
import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Badge, Button, Group, Loader, NumberInput, Portal, SegmentedControl, Slider, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconArrowBackUp, IconArrowDown, IconArrowLeft, IconArrowRight, IconArrowUp, IconFocusCentered, IconGripVertical, IconMinus, IconPlus, IconX } from '@tabler/icons-react';
import type { StudioArt } from '../../shared/studio';
import { framedArt } from './kit';
import { notifyError } from '../lib/app-context';
import { facesChanged, studioCall } from './GraphicStudio';
import { forgetCropArt } from './CropGraphics';

type Box = [number, number, number, number];
interface Picture {
  pick: string;
  label: string;
  rel: string;
  thumb: string;
  aspect: number;
  face: Box | null;
  nudge: { dx?: number; dy?: number; zoom?: number } | null;
  manual: boolean;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The automatic face, when there is none: the upper middle of the picture. */
const defaultFace = (aspect: number): Box => {
  const fh = 0.12;
  const fw = (fh / aspect) * 0.85;
  return [0.5 - fw / 2, 0.15, fw, fh];
};

const artMem = new Map<string, { url: string; aspect: number }>();

/** The box shapes of the Tokon paper diamonds and a matchup card, framed like the graphic does. */
function LandPreview({ art, shape }: { art: StudioArt | null; shape: 'diamond' | 'half' | 'wide' }) {
  if (!art) return <Loader size="xs" />;
  const W = shape === 'wide' ? 200 : 120;
  const H = shape === 'wide' ? 100 : 120;
  let inner = '';
  if (shape === 'wide') inner = framedArt(art, 0, 0, W, H, '');
  else if (shape === 'diamond') {
    // One diamond, or one of a team of 4's quarters (framed the same way).
    const path = 'M60 0L120 60L60 120L0 60Z';
    inner = `<clipPath id="lfClip"><path d="${path}"/></clipPath><g clip-path="url(#lfClip)">${framedArt(art, 0, 0, 120, 120, '', undefined, { tighter: 1.05 })}</g><path d="${path}" fill="none" stroke="#f26b1d" stroke-width="3"/>`;
  } else {
    // A team of 2: the left half of the diamond, a box as tall as the diamond.
    const path = 'M60 0L60 120L0 60Z';
    inner = `<clipPath id="lfClip"><path d="${path}"/></clipPath><g clip-path="url(#lfClip)">${framedArt(art, 0, 0, 60, 120, '', undefined, { tighter: 0.85 })}</g><path d="M60 0L120 60L60 120L0 60Z" fill="none" stroke="#f26b1d" stroke-width="3"/><path d="M60 0V120" stroke="#f26b1d" stroke-width="3"/>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" style="display:block;margin:0 auto;background:#efe6da;border-radius:4px">${inner}</svg>`;
  return <div dangerouslySetInnerHTML={{ __html: svg }} />;
}

export interface LiveFaceProps {
  gameName: string;
  /** The pick on the graphic ("Aang", or "Aang (1)" for another picture). */
  name: string;
  /** Who it's for, for the title. */
  player?: string;
  /** Use another picture of the character on the graphic. */
  onPick: (pick: string) => void;
  onClose: () => void;
}

export default function LiveFace({ gameName, name, player, onPick, onClose }: LiveFaceProps) {
  const [pics, setPics] = useState<Picture[] | null>(null);
  const [base, setBase] = useState('');
  const [rel, setRel] = useState('');
  const [art, setArt] = useState<{ url: string; aspect: number } | null>(null);
  const [face, setFace] = useState<Box | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pos, setPos] = useState(() => ({ x: 250, y: Math.max(70, window.innerHeight - 700) }));
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'move' | 'resize' | 'draw'; x: number; y: number; start: Box } | null>(null);
  const win = useRef<{ x: number; y: number; px: number; py: number } | null>(null);

  // The character's pictures; the one the graphic uses is selected.
  useEffect(() => {
    let live = true;
    setPics(null);
    studioCall<{ base: string; pictures: Picture[] }>('characterPictures', gameName, name)
      .then((r) => {
        if (!live) return;
        setBase(r.base);
        setPics(r.pictures);
        const mine = r.pictures.find((p) => norm(p.pick) === norm(name)) || r.pictures[0];
        if (mine) setRel(mine.rel);
      })
      .catch((e) => {
        if (live) setPics([]);
        notifyError(e);
      });
    return () => {
      live = false;
    };
  }, [gameName, name.replace(/\s*\(\d\)$/, '')]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = pics?.find((p) => p.rel === rel);

  useEffect(() => {
    if (!cur) return;
    let live = true;
    setFace(cur.face || defaultFace(cur.aspect));
    setZoom(cur.nudge?.zoom || 1);
    setDirty(false);
    const hit = artMem.get(cur.rel);
    setArt(hit || null);
    if (!hit)
      studioCall<{ url: string; aspect: number }>('faceArt', cur.rel)
        .then((a) => {
          if (artMem.size > 30) artMem.delete(artMem.keys().next().value as string);
          artMem.set(cur.rel, a);
          if (live) setArt(a);
        })
        .catch(notifyError);
    return () => {
      live = false;
    };
  }, [cur?.rel]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!cur || !face || !dirty) return;
    setSaving(true);
    try {
      const nudge = { ...(cur.nudge || {}), zoom };
      await studioCall('saveFace', cur.rel, face, nudge);
      forgetCropArt();
      facesChanged();
      setPics((l) => (l ? l.map((p) => (p.rel === cur.rel ? { ...p, face, nudge, manual: true } : p)) : l));
      setDirty(false);
    } catch (e) {
      notifyError(e, 'Could not save the face');
    } finally {
      setSaving(false);
    }
  };
  // Saves (and updates the preview) a moment after you stop.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void save(), 450);
    return () => clearTimeout(t);
  }, [face, zoom, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = async (p: Picture) => {
    await save();
    setRel(p.rel);
    if (norm(p.pick) !== norm(name)) onPick(p.pick);
  };

  // The face box: draw, move, resize, scroll to grow / shrink (as in Face mode).
  const point = (e: React.PointerEvent) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const down = (e: React.PointerEvent, mode: 'move' | 'resize' | 'draw') => {
    if (!face) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = point(e);
    drag.current = { mode, x: p.x, y: p.y, start: mode === 'draw' ? [p.x, p.y, 0, 0] : face };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    const [x, y, w, h] = d.start;
    let next: Box;
    if (d.mode === 'move') next = [x + p.x - d.x, y + p.y - d.y, w, h];
    else if (d.mode === 'resize') next = [x, y, Math.max(0.01, w + p.x - d.x), Math.max(0.01, h + p.y - d.y)];
    else next = [Math.min(d.x, p.x), Math.min(d.y, p.y), Math.max(0.01, Math.abs(p.x - d.x)), Math.max(0.01, Math.abs(p.y - d.y))];
    setFace(next);
    setDirty(true);
  };
  const up = () => (drag.current = null);
  const wheel = (e: React.WheelEvent) => {
    if (!face) return;
    const k = e.deltaY > 0 ? 1.05 : 1 / 1.05;
    const [x, y, w, h] = face;
    setFace([x + (w - w * k) / 2, y + (h - h * k) / 2, w * k, h * k]);
    setDirty(true);
  };

  // Fine adjustments: move the box a little (Shift = more), make it a little bigger / smaller.
  const nudge = (dx: number, dy: number) => {
    if (!face) return;
    const [x, y, w, h] = face;
    setFace([x + dx * w, y + dy * h, w, h]);
    setDirty(true);
  };
  const grow = (k: number) => {
    if (!face) return;
    const [x, y, w, h] = face;
    setFace([x + (w - w * k) / 2, y + (h - h * k) / 2, w * k, h * k]);
    setDirty(true);
  };
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!panel.current?.matches(':hover') || (e.target as HTMLElement)?.closest('input, textarea')) return;
      const step = e.shiftKey ? 0.15 : 0.03;
      const map: Record<string, () => void> = {
        ArrowLeft: () => nudge(step, 0),
        ArrowRight: () => nudge(-step, 0),
        ArrowUp: () => nudge(0, step),
        ArrowDown: () => nudge(0, -step),
        '+': () => grow(1 / (e.shiftKey ? 1.08 : 1.02)),
        '=': () => grow(1 / (e.shiftKey ? 1.08 : 1.02)),
        '-': () => grow(e.shiftKey ? 1.08 : 1.02),
      };
      const fn = map[e.key];
      if (!fn) return;
      e.preventDefault();
      fn();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  const [shape, setShape] = useState<'diamond' | 'half' | 'wide'>('diamond');

  // Move the panel by its title bar.
  const winDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    win.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
  };
  const winMove = (e: React.PointerEvent) => {
    const w = win.current;
    if (!w) return;
    setPos({ x: Math.max(0, Math.min(window.innerWidth - 120, w.px + e.clientX - w.x)), y: Math.max(0, Math.min(window.innerHeight - 60, w.py + e.clientY - w.y)) });
  };

  const aspect = art?.aspect || cur?.aspect || 1;
  const max = 340;
  const sw = aspect >= 1 ? max : Math.round(max * aspect);
  const sh = Math.round(sw / aspect);

  return (
    <Portal>
      <div
        ref={panel}
        style={{
          position: 'fixed',
          left: pos.x,
          top: pos.y,
          width: 400,
          zIndex: 300,
          background: 'var(--afgc-panel, #161a2c)',
          border: '1px solid var(--afgc-line, #2a3350)',
          borderRadius: 10,
          boxShadow: '0 12px 40px rgba(0,0,0,0.55)',
        }}
      >
        <div
          onPointerDown={winDown}
          onPointerMove={winMove}
          onPointerUp={() => (win.current = null)}
          style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderBottom: '1px solid var(--afgc-line, #2a3350)', cursor: 'grab', userSelect: 'none' }}
        >
          <IconGripVertical size={14} opacity={0.5} />
          <Text size="sm" fw={650} truncate style={{ flex: 1 }}>
            Live edit · {base || name}
            {player ? <Text span size="xs" c="dimmed">{`  (${player})`}</Text> : null}
          </Text>
          {saving ? <Loader size={12} /> : dirty ? <Text size="xs" c="dimmed">…</Text> : cur?.manual ? <Text size="xs" c="green">saved</Text> : null}
          <ActionIcon size="sm" variant="subtle" onPointerDown={(e) => e.stopPropagation()} onClick={() => void save().then(onClose)} aria-label="Close live edit">
            <IconX size={14} />
          </ActionIcon>
        </div>

        <div style={{ padding: 10 }}>
          {pics === null ? (
            <Loader size="sm" />
          ) : !pics.length ? (
            <Text size="xs" c="dimmed">
              No art for {base || name} in your character images folder, so there's no face to place.
            </Text>
          ) : (
            <>
              {pics.length > 1 && (
                <>
                  <Text size="xs" fw={600} mb={4}>
                    Picture on the graphic
                  </Text>
                  <Group gap={6} mb={8}>
                    {pics.map((p) => (
                      <Tooltip key={p.rel} label={p.label === 'main' ? 'The default picture' : p.label}>
                        <UnstyledButton
                          onClick={() => void choose(p)}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 2,
                            padding: 3,
                            borderRadius: 6,
                            border: `2px solid ${p.rel === rel ? '#ffd43b' : 'transparent'}`,
                          }}
                        >
                          <div style={{ width: 48, height: 48, borderRadius: 4, background: `#2c2c40 url(${p.thumb}) center top / cover no-repeat` }} />
                          <Text size="10px" c={p.rel === rel ? undefined : 'dimmed'}>
                            {p.label || 'main'}
                          </Text>
                        </UnstyledButton>
                      </Tooltip>
                    ))}
                  </Group>
                </>
              )}
              <Text size="xs" c="dimmed" mb={6}>
                Drag across the face to draw the box, drag it to move, its corner to resize, scroll to grow or shrink. The preview updates as you go.
              </Text>
              <div style={{ display: 'flex', justifyContent: 'center' }}>
                {!art ? (
                  <Loader size="sm" />
                ) : (
                  <div
                    ref={stage}
                    onPointerDown={(e) => down(e, 'draw')}
                    onPointerMove={move}
                    onPointerUp={up}
                    onWheel={wheel}
                    style={{ position: 'relative', width: sw, height: sh, background: `#2c2c40 url(${art.url}) center / 100% 100% no-repeat`, cursor: 'crosshair', userSelect: 'none', touchAction: 'none' }}
                  >
                    {face && (
                      <div
                        onPointerDown={(e) => down(e, 'move')}
                        style={{
                          position: 'absolute',
                          left: `${face[0] * 100}%`,
                          top: `${face[1] * 100}%`,
                          width: `${face[2] * 100}%`,
                          height: `${face[3] * 100}%`,
                          border: '2px solid #ffd43b',
                          boxShadow: '0 0 0 9999px rgba(0,0,0,0.35)',
                          cursor: 'move',
                        }}
                      >
                        <div
                          onPointerDown={(e) => down(e, 'resize')}
                          style={{ position: 'absolute', right: -7, bottom: -7, width: 14, height: 14, background: '#ffd43b', borderRadius: 3, cursor: 'nwse-resize' }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
              <Group mt="sm" gap={10} align="flex-start" wrap="nowrap">
                <div>
                  <Text size="10px" c="dimmed" mb={2}>
                    Fine moves (or arrow keys over this panel, Shift = more)
                  </Text>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 28px)', gap: 3 }}>
                    <span />
                    <Tooltip label="Character up">
                      <ActionIcon size="md" variant="default" onClick={() => nudge(0, 0.04)} aria-label="Up">
                        <IconArrowUp size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <span />
                    <Tooltip label="Character left">
                      <ActionIcon size="md" variant="default" onClick={() => nudge(0.04, 0)} aria-label="Left">
                        <IconArrowLeft size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Re-center the box">
                      <ActionIcon
                        size="md"
                        variant="default"
                        onClick={() => {
                          if (!cur) return;
                          setFace(defaultFace(art?.aspect || cur.aspect));
                          setDirty(true);
                        }}
                        aria-label="Re-center"
                      >
                        <IconFocusCentered size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Character right">
                      <ActionIcon size="md" variant="default" onClick={() => nudge(-0.04, 0)} aria-label="Right">
                        <IconArrowRight size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <span />
                    <Tooltip label="Character down">
                      <ActionIcon size="md" variant="default" onClick={() => nudge(0, -0.04)} aria-label="Down">
                        <IconArrowDown size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <span />
                  </div>
                  <Group gap={3} mt={4}>
                    <Tooltip label="Closer (the face bigger), + key">
                      <ActionIcon size="md" variant="default" onClick={() => grow(1 / 1.03)} aria-label="Closer">
                        <IconPlus size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Further (more of the character), - key">
                      <ActionIcon size="md" variant="default" onClick={() => grow(1.03)} aria-label="Further">
                        <IconMinus size={14} />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                </div>
                <div style={{ flex: 1 }}>
                  <Group justify="space-between" mb={2}>
                    <Text size="10px" c="dimmed">
                      How it lands
                    </Text>
                    <SegmentedControl
                      size="xs"
                      value={shape}
                      onChange={(v) => setShape(v as typeof shape)}
                      data={[
                        { value: 'diamond', label: 'Diamond' },
                        { value: 'half', label: 'Team of 2' },
                        { value: 'wide', label: 'Card' },
                      ]}
                    />
                  </Group>
                  <LandPreview art={art && face ? { url: art.url, aspect: art.aspect, face, nudge: { ...(cur?.nudge || {}), zoom } } : null} shape={shape} />
                </div>
              </Group>
              <Group mt="sm" gap="sm" align="center" wrap="nowrap">
                <Text size="xs" fw={600} w={44}>
                  Zoom
                </Text>
                <Slider
                  style={{ flex: 1 }}
                  size="sm"
                  min={0.6}
                  max={1.8}
                  step={0.01}
                  value={zoom}
                  onChange={(v) => {
                    setZoom(v);
                    setDirty(true);
                  }}
                  label={(v) => `${Math.round(v * 100)}%`}
                />
                <NumberInput
                  size="xs"
                  w={74}
                  min={60}
                  max={180}
                  step={1}
                  suffix="%"
                  value={Math.round(zoom * 100)}
                  onChange={(v) => {
                    const n = Number(v);
                    if (!isFinite(n) || n < 60 || n > 180) return;
                    setZoom(n / 100);
                    setDirty(true);
                  }}
                />
              </Group>
              <Group mt="sm" gap={6}>
                <Button
                  size="compact-xs"
                  variant="default"
                  leftSection={<IconArrowBackUp size={13} />}
                  onClick={() => {
                    if (!cur) return;
                    setFace(cur.face || defaultFace(cur.aspect));
                    setZoom(cur.nudge?.zoom || 1);
                    setDirty(false);
                  }}
                >
                  Undo
                </Button>
                {cur && !cur.manual && (
                  <Badge size="xs" color="gray" variant="outline">
                    auto face
                  </Badge>
                )}
              </Group>
              <Text size="10px" c="dimmed" mt={8}>
                The face is saved for this picture everywhere (every graphic and theme), like Face mode.
              </Text>
            </>
          )}
        </div>
      </div>
    </Portal>
  );
}
