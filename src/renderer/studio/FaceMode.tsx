// src/renderer/studio/FaceMode.tsx
//
// Graphics > Crops > Face mode: drag a box over a character's face once and every graphic (every
// theme, every box size) frames the full art on it. Saved to Assets\character images\faces.json.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Autocomplete, Badge, Button, Group, Loader, Popover, ScrollArea, Slider, Stack, Switch, Text, Tooltip } from '@mantine/core';
import { IconArrowBackUp, IconChevronLeft, IconChevronRight, IconExternalLink, IconFocusCentered, IconPencil } from '@tabler/icons-react';
import type { StudioArt, StudioRosterEntry } from '../../shared/studio';
import { Panel } from '../components/ui';
import { notifyError } from '../lib/app-context';
import { facesChanged, studioCall } from './GraphicStudio';
import { framedArt } from './kit';
import { forgetCropArt } from './CropGraphics';

/** Big pictures already loaded (kept while the app is open, so Prev / Next is instant). */
const artMem = new Map<string, { url: string; aspect: number }>();
const loadArt = (rel: string) => {
  const hit = artMem.get(rel);
  if (hit) return Promise.resolve(hit);
  return studioCall<{ url: string; aspect: number }>('faceArt', rel).then((a) => {
    if (artMem.size > 60) artMem.delete(artMem.keys().next().value as string);
    artMem.set(rel, a);
    return a;
  });
};

type Box = [number, number, number, number];
interface FaceEntry {
  name: string;
  rel: string;
  thumb: string;
  aspect: number;
  face: Box | null;
  nudge: { dx?: number; dy?: number; zoom?: number } | null;
  manual: boolean;
  template: string;
  hasTemplate: boolean;
}

/** Boxes the graphics draw, with where the face sits across (ax) in each. */
const PREVIEWS: Array<{ label: string; w: number; h: number; ax?: number }> = [
  { label: 'Top 8 matchup', w: 436, h: 218 },
  { label: 'Results row (2nd–7th)', w: 560, h: 100, ax: 0.32 },
  { label: 'Leaderboard bar', w: 240, h: 60, ax: 0.4 },
  { label: 'Team slice', w: 109, h: 218 },
  { label: 'Square / diamond', w: 192, h: 192 },
  { label: 'Qualified card', w: 300, h: 150 },
  { label: 'Upcoming · Top 8 block', w: 300, h: 64, ax: 0.5 },
  { label: 'Upcoming · game card', w: 270, h: 330 },
  { label: 'Upcoming · vertical day', w: 260, h: 200 },
];

function Preview({ art, w, h, ax, scale }: { art: StudioArt; w: number; h: number; ax?: number; scale: number }) {
  const inner = framedArt(art, 0, 0, w, h, '', undefined, { ax });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${Math.round(w * scale)}" height="${Math.round(h * scale)}" style="display:block;border-radius:4px;background:#2c2c40">${inner}</svg>`;
  return <div dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** The automatic face, when there is none: the upper middle of the picture. */
const defaultFace = (aspect: number): Box => {
  const fh = 0.12;
  const fw = (fh / aspect) * 0.85;
  return [0.5 - fw / 2, 0.15, fw, fh];
};

export default function FaceMode({ folder, label }: { folder: string; label: string }) {
  const [list, setList] = useState<FaceEntry[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [art, setArt] = useState<{ url: string; aspect: number } | null>(null);
  const [face, setFace] = useState<Box | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [onlyAuto, setOnlyAuto] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: 'move' | 'resize' | 'draw'; x: number; y: number; start: Box } | null>(null);

  // Rename: the names start.gg uses (the ones with no art first), so the art can be named to match.
  const [gameName, setGameName] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [renameOpen, setRenameOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState(false);
  useEffect(() => {
    if (!gameName) return;
    studioCall<StudioRosterEntry[]>('roster', null, gameName)
      .then((r) => {
        const noArt = r.filter((x) => !x.hasArt).map((x) => x.name);
        const rest = r.filter((x) => x.hasArt).map((x) => x.name.replace(/\s*\(\d\)$/, ''));
        setNames([...new Set([...noArt, ...rest])]);
      })
      .catch(() => undefined);
  }, [gameName, list?.length]);

  const reloadList = (selectRel?: string) =>
    studioCall<{ gameName: string; characters: FaceEntry[] }>('faceCharacters', folder).then((r) => {
      setGameName(r.gameName);
      setList(r.characters);
      if (selectRel) {
        const i = r.characters.findIndex((c) => c.rel === selectRel);
        if (i >= 0) setIdx(i);
      }
    });

  const rename = async () => {
    if (!cur || !newName.trim()) return;
    setRenaming(true);
    try {
      if (dirty) await save();
      const r = await studioCall<{ rel: string; renamed: number }>('renameArt', cur.rel, newName.trim());
      artMem.delete(cur.rel);
      forgetCropArt();
      facesChanged();
      await reloadList(r.rel);
      setRenameOpen(false);
    } catch (e) {
      notifyError(e, 'Could not rename the art');
    } finally {
      setRenaming(false);
    }
  };

  useEffect(() => {
    let live = true;
    setList(null);
    setIdx(0);
    studioCall<{ gameName: string; characters: FaceEntry[] }>('faceCharacters', folder)
      .then((r) => {
        if (!live) return;
        setGameName(r.gameName);
        setList(r.characters);
      })
      .catch((e) => {
        if (live) setList([]);
        notifyError(e);
      });
    return () => {
      live = false;
    };
  }, [folder]);

  const shown = useMemo(() => (list || []).map((c, i) => ({ c, i })).filter((x) => !onlyAuto || !x.c.manual), [list, onlyAuto]);
  const cur = list?.[idx];

  // Load the big picture and the saved face for the current character.
  useEffect(() => {
    if (!cur) return;
    let live = true;
    setArt(artMem.get(cur.rel) || null);
    setFace(cur.face || defaultFace(cur.aspect));
    setZoom(cur.nudge?.zoom || 1);
    setDirty(false);
    loadArt(cur.rel)
      .then((a) => {
        if (!live) return;
        setArt(a);
        // Get the next and previous characters ready.
        if (list?.length) for (const d of [1, -1]) void loadArt(list[(idx + d + list.length) % list.length].rel).catch(() => undefined);
      })
      .catch((e) => notifyError(e));
    return () => {
      live = false;
    };
  }, [cur?.rel]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (): Promise<boolean> => {
    if (!cur || !face || !dirty) return true;
    setSaving(true);
    try {
      const nudge = { ...(cur.nudge || {}), zoom };
      await studioCall('saveFace', cur.rel, face, nudge);
      forgetCropArt();
      facesChanged();
      setList((l) => (l ? l.map((x) => (x.rel === cur.rel ? { ...x, face, nudge, manual: true } : x)) : l));
      setDirty(false);
      return true;
    } catch (e) {
      notifyError(e, 'Could not save the face');
      return false;
    } finally {
      setSaving(false);
    }
  };
  // Saves as you go: a moment after you stop dragging.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void save(), 600);
    return () => clearTimeout(t);
  }, [face, zoom, dirty]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = async (to: number) => {
    if (!list?.length) return;
    await save();
    setIdx((to + list.length) % list.length);
  };
  const step = (d: number) => {
    const pos = shown.findIndex((x) => x.i === idx);
    const next = shown[(pos + d + shown.length) % shown.length];
    if (next) void go(next.i);
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest('input, textarea')) return;
      if (e.key === 'ArrowRight' || e.key === 'd') step(1);
      if (e.key === 'ArrowLeft' || e.key === 'a') step(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // Drag the box to move it, its corner to resize, or anywhere else to draw a new one.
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
  // Scroll over the picture to make the face box bigger or smaller around its middle.
  const wheel = (e: React.WheelEvent) => {
    if (!face) return;
    const k = e.deltaY > 0 ? 1.05 : 1 / 1.05;
    const [x, y, w, h] = face;
    setFace([x + (w - w * k) / 2, y + (h - h * k) / 2, w * k, h * k]);
    setDirty(true);
  };

  if (list === null) return <Loader size="sm" />;
  if (!list.length)
    return (
      <Text c="dimmed" size="sm">
        The graphics can't draw {label} yet: the app only finds art named like full_&lt;Name&gt;_0.png or file_&lt;Name&gt;_0.png (or Tokon's Standing art).
      </Text>
    );

  const previewArt: StudioArt | null = art && face ? { url: art.url, aspect: art.aspect, face, nudge: { ...(cur?.nudge || {}), zoom } } : null;
  const maxW = 640;
  const maxH = 640;
  const aspect = art?.aspect || cur?.aspect || 1;
  const sw = aspect >= maxW / maxH ? maxW : Math.round(maxH * aspect);
  const sh = Math.round(sw / aspect);
  const handled = list.filter((c) => c.manual).length;

  return (
    <div style={{ display: 'grid', gridTemplateColumns: '220px minmax(420px, 660px) 1fr', gap: 16, alignItems: 'start' }}>
      <Panel title={`${label}`} padded={false}>
        <div style={{ padding: '8px 10px' }}>
          <Text size="xs" c="dimmed">
            {handled} of {list.length} placed by hand
          </Text>
          <Switch size="xs" mt={6} label="Only ones not done yet" checked={onlyAuto} onChange={(e) => setOnlyAuto(e.currentTarget.checked)} />
        </div>
        <ScrollArea h={640}>
          {shown.map(({ c, i }) => (
            <div
              key={c.rel}
              onClick={() => void go(i)}
              style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 10px', cursor: 'pointer', background: i === idx ? 'var(--afgc-line-soft)' : undefined }}
            >
              <div style={{ width: 34, height: 34, borderRadius: 4, background: `#2c2c40 url(${c.thumb}) center top / cover no-repeat`, flexShrink: 0 }} />
              <Text size="sm" truncate style={{ flex: 1 }}>
                {c.name}
              </Text>
              {c.manual ? (
                <Badge size="xs" color="green" variant="light">
                  set
                </Badge>
              ) : (
                <Badge size="xs" color="gray" variant="outline">
                  auto
                </Badge>
              )}
            </div>
          ))}
        </ScrollArea>
      </Panel>

      <Panel
        title={cur?.name || ''}
        actions={
          <>
            {saving ? <Loader size="xs" /> : dirty ? <Text size="xs" c="dimmed">unsaved</Text> : cur?.manual ? <Text size="xs" c="green">saved</Text> : null}
            <Popover
              opened={renameOpen}
              onChange={setRenameOpen}
              position="bottom-end"
              withArrow
              shadow="md"
              trapFocus
            >
              <Popover.Target>
                <Tooltip label="Rename this art so it matches the character's name on start.gg">
                  <Button
                    size="compact-xs"
                    variant="default"
                    leftSection={<IconPencil size={13} />}
                    onClick={() => {
                      setNewName(cur ? cur.name.replace(/\s*·.*$/, '').replace(/\s*\(\d\)$/, '') : '');
                      setRenameOpen((o) => !o);
                    }}
                  >
                    Rename
                  </Button>
                </Tooltip>
              </Popover.Target>
              <Popover.Dropdown>
                <Stack gap={8} w={300}>
                  <Autocomplete
                    size="xs"
                    label="Character name"
                    description="Pick start.gg's name (the ones with no art are at the top) or type one. Every file of this character, its crops and its face are renamed."
                    data={names}
                    value={newName}
                    onChange={setNewName}
                    onKeyDown={(e) => e.key === 'Enter' && void rename()}
                    data-autofocus
                  />
                  <Group justify="flex-end" gap={6}>
                    <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setRenameOpen(false)}>
                      Cancel
                    </Button>
                    <Button size="compact-xs" loading={renaming} disabled={!newName.trim()} onClick={() => void rename()}>
                      Rename
                    </Button>
                  </Group>
                </Stack>
              </Popover.Dropdown>
            </Popover>
            <Button size="compact-xs" variant="default" leftSection={<IconChevronLeft size={13} />} onClick={() => step(-1)}>
              Prev
            </Button>
            <Button size="compact-xs" variant="default" rightSection={<IconChevronRight size={13} />} onClick={() => step(1)}>
              Next
            </Button>
          </>
        }
      >
        <Text size="xs" c="dimmed" mb={8}>
          Drag across the face (forehead to chin) to draw the box, drag it to move, drag its corner to resize, scroll to grow or shrink it. ← → for
          the previous / next character. It saves by itself.
        </Text>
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
        <Group mt="sm" gap="sm" align="center">
          <Text size="xs" fw={600} w={110}>
            Zoom in the boxes
          </Text>
          <Slider
            style={{ flex: 1 }}
            min={0.6}
            max={1.8}
            step={0.02}
            value={zoom}
            onChange={(v) => {
              setZoom(v);
              setDirty(true);
            }}
            label={(v) => `${Math.round(v * 100)}%`}
            marks={[{ value: 1, label: '100%' }]}
          />
        </Group>
        <Group mt="lg" gap={6}>
          <Tooltip label="Back to the face as it was saved">
            <Button
              size="xs"
              variant="default"
              leftSection={<IconArrowBackUp size={14} />}
              onClick={() => {
                if (!cur) return;
                setFace(cur.face || defaultFace(cur.aspect));
                setZoom(cur.nudge?.zoom || 1);
                setDirty(false);
              }}
            >
              Undo changes
            </Button>
          </Tooltip>
          <Tooltip label="Put the box back in the middle of the picture">
            <Button
              size="xs"
              variant="default"
              leftSection={<IconFocusCentered size={14} />}
              onClick={() => {
                if (!cur) return;
                setFace(defaultFace(art?.aspect || cur.aspect));
                setDirty(true);
              }}
            >
              Re-center box
            </Button>
          </Tooltip>
          {cur?.hasTemplate && (
            <Button size="xs" variant="subtle" leftSection={<IconExternalLink size={14} />} onClick={() => void studioCall('cropOpen', cur.template).catch(notifyError)}>
              Affinity template
            </Button>
          )}
        </Group>
      </Panel>

      <Panel title="How it lands">
        {!previewArt ? (
          <Loader size="sm" />
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14 }}>
            {PREVIEWS.map((p) => (
              <div key={p.label}>
                <Text size="xs" c="dimmed" mb={4}>
                  {p.label}
                </Text>
                <Preview art={previewArt} w={p.w} h={p.h} ax={p.ax} scale={p.w > 300 ? 0.75 : 1} />
              </div>
            ))}
          </div>
        )}
        <Text size="xs" c="dimmed" mt="md">
          Every theme and team size frames from this face. Check the whole set in <b>In graphics</b>.
        </Text>
      </Panel>
    </div>
  );
}
