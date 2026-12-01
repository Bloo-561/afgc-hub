// src/renderer/studio/GraphicStudio.tsx
//
// The editor shared by every studio graphic: theme, page layout
// (leaderboards), accent colour, your own background picture, title, live
// preview and Save images (PNG + SVG for Affinity). The wrapper (Top 8,
// Leaderboard) supplies the drawing.
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Checkbox, ColorInput, Group, Popover, SegmentedControl, Select, Slider, Stack, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconArrowBackUp, IconClipboard, IconHandMove, IconDeviceFloppy, IconFolder, IconLink, IconPhoto, IconStar, IconStarFilled, IconTrash, IconX } from '@tabler/icons-react';
import type { StudioArt, StudioArtTweak, StudioKind, StudioLayout, StudioLook, StudioPrefs, StudioThemeId, StudioTour } from '../../shared/studio';
import { cleanError } from '../lib/api';
import { notifyError, notifyOk } from '../lib/app-context';
import { setArtTweaks, THEME_ORDER, THEMES, themed, type Backdrop, type LayoutId, type Theme } from './kit';
import { svgToPng } from './png';
import SaveButton from './SaveButton';
import { affinityFonts } from './affinityfonts';
import { backgroundPalette, themeFromPalette, type BgPalette } from './palette';
import { grayGraphic, prepareGray, swapGray } from './grayart';
import { AdjustLayer, artMarks, patchSvg, type ArtDelta } from './AdjustArt';

const FACES_EVENT = 'afgc:faces-changed';
let facesVersion = 0;

/** Face mode saved a face: every open graphic loads its character art again. */
export function facesChanged() {
  facesVersion++;
  window.dispatchEvent(new Event(FACES_EVENT));
}

/** Goes up each time a face is saved; put it in an art-loading effect's dependencies. */
export function useFacesVersion(): number {
  const [v, setV] = useState(facesVersion);
  useEffect(() => {
    const on = () => setV(facesVersion);
    window.addEventListener(FACES_EVENT, on);
    return () => window.removeEventListener(FACES_EVENT, on);
  }, []);
  return v;
}

export function studioCall<T>(method: string, ...args: unknown[]): Promise<T> {
  return window.afgc.invoke<T>(`studio:${method}`, ...args).catch((e: unknown) => {
    throw new Error(cleanError(e));
  });
}

const fontCache = new Map<StudioThemeId, { css: string; missing: string[] }>();
export async function fontsFor(theme: StudioThemeId) {
  const hit = fontCache.get(theme);
  if (hit) return hit;
  const res = await studioCall<{ css: string; missing: string[] }>('fonts', theme);
  fontCache.set(theme, res);
  return res;
}

const artCache = new Map<StudioThemeId, string>();
export async function themeArtFor(theme: StudioThemeId) {
  const hit = artCache.get(theme);
  if (hit !== undefined) return hit;
  const res = await studioCall<string>('themeArt', theme).catch(() => '');
  artCache.set(theme, res);
  return res;
}

export const LAYOUT_NAMES: Record<LayoutId, string> = {
  cards: 'Cards with art (2 × 10)',
  rankings: 'Rankings list (3 × 10, no art)',
  combined: 'Qualifiers + standings (one page)',
  slots: 'Qualifier diamonds (teams)',
  regions: 'Regional point leaders (a column per region)',
  bending: 'Pro-Bending qualifiers (element colours)',
  finalists: 'Finalists (everyone who qualified, by how)',
  usage: 'Character usage (how many players use each character)',
  race: 'The race (players around the cut-off, and what the last event changed)',
};

export interface BuildArgs {
  theme: Theme;
  layout: LayoutId;
  fontsCss: string;
  backdrop: Backdrop;
  title: string;
  /** Your note line (leaderboards). */
  note: string;
  showPoints: boolean;
  /** False when you switched the entrant count off. */
  showEntrants: boolean;
  /** False when you switched the date off. */
  showDate: boolean;
  /** False when you switched the hashtag off. */
  showHashtag: boolean;
  /** Character usage chart: mains only. */
  mainsOnly: boolean;
  /** Character usage chart: list unused characters too. */
  showZeros: boolean;
  /** Champion graphic style ('' = panel). */
  championStyle: string;
  /** Top 8 Results style ('' = standard, podium). */
  resultsStyle: string;
}

export interface GraphicStudioProps {
  kind: StudioKind;
  /** Where your choices are remembered ("event.123", "circuit.4"). */
  prefsKey: string;
  prefs: StudioPrefs;
  suggestedTheme: StudioThemeId;
  /** The tour, so the theme you pick becomes its default. */
  tour?: StudioTour;
  texture: string;
  /** Folder name for the saved images ("FCC7 GGST"). */
  fileTitle: string;
  /** The event these belong to: saved in its own folder (Exports\\Events\\2026\\2026-11-07 Headstomper 2026). */
  /** This graphic's own art parts for the zoom / move sliders (when it isn't one of the standard kinds). */
  artParts?: Array<{ value: string; label: string }>;
  place?: { event: string; startAt?: number | null; timezone?: string | null; game?: string; fileName?: string; rankings?: string };
  /** Draws the pages. */
  build: (a: BuildArgs) => Array<{ name: string; svg: string }>;
  showPointsToggle?: boolean | ((layout: LayoutId) => boolean);
  /** Offer "Show entrant count" (graphics that print it). */
  entrantsToggle?: boolean;
  /** Leaderboards: offer the page layouts. */
  layouts?: boolean;
  /** Offer "Show hashtag". */
  hashtagToggle?: boolean;
  /** Offer a note line drawn above the footer. */
  noteField?: boolean;
  /** The post that goes with this graphic: adds a Copy post button. */
  post?: (a: { layout: LayoutId; note: string; showHashtag: boolean; mainsOnly: boolean; showPoints: boolean }) => string | Promise<string>;
  titlePlaceholder: string | ((layout: LayoutId) => string);
  warnings?: string[];
  /** The tournament whose logo goes top right: add or replace it from a file or the clipboard. */
  logo?: { tournament: string; found: boolean; onChange: () => void };
}

/** Add or replace a tournament's logo in Assets\tournament logos (from a file, or a picture you copied). */
export function LogoButtons({ logo, compact }: { logo: NonNullable<GraphicStudioProps['logo']>; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const add = async (from: 'file' | 'clipboard' | 'url') => {
    setBusy(true);
    try {
      const saved = await studioCall<{ name: string; path: string } | null>('importLogo', logo.tournament, from, link);
      if (saved) {
        if (from === 'url') setLink('');
        notifyOk(`Saved as tournament logos\\${saved.name}. Every event of this series will use it.`, 'Logo added');
        logo.onChange();
      }
    } catch (e) {
      notifyError(e, 'Could not add the logo');
    } finally {
      setBusy(false);
    }
  };
  if (compact)
    return (
      <Group gap={4} wrap="nowrap">
        <Button size="compact-xs" variant="default" loading={busy} leftSection={<IconPhoto size={12} />} onClick={() => void add('file')}>
          {logo.found ? 'Replace…' : 'Add…'}
        </Button>
        <Tooltip label="Copy a logo image (right-click > Copy image in your browser), then click this">
          <Button size="compact-xs" variant="default" loading={busy} leftSection={<IconClipboard size={12} />} onClick={() => void add('clipboard')}>
            Paste
          </Button>
        </Tooltip>
        <Popover position="bottom-end" width={320} withinPortal shadow="md" trapFocus>
          <Popover.Target>
            <Button size="compact-xs" variant="default" loading={busy} leftSection={<IconLink size={12} />}>
              Link
            </Button>
          </Popover.Target>
          <Popover.Dropdown p={8}>
            <Text size="xs" c="dimmed" mb={6}>
              Paste a link to the logo (a picture, or a page that shows it, like the organizer's site). Not Liquipedia: the app only uses their API.
            </Text>
            <Group gap={6} wrap="nowrap">
              <TextInput
                size="xs"
                style={{ flex: 1 }}
                placeholder="https://…png"
                value={link}
                onChange={(e) => setLink(e.currentTarget.value)}
                onKeyDown={(e) => e.key === 'Enter' && link.trim() && void add('url')}
                data-autofocus
              />
              <Button size="xs" variant="light" loading={busy} disabled={!link.trim()} onClick={() => void add('url')}>
                Save
              </Button>
            </Group>
          </Popover.Dropdown>
        </Popover>
      </Group>
    );
  return (
    <Group gap={6} align="flex-end">
      <Button size="xs" variant="default" loading={busy} leftSection={<IconPhoto size={14} />} onClick={() => void add('file')}>
        {logo.found ? 'Replace logo…' : 'Add logo…'}
      </Button>
      <Tooltip label="Copy a logo image (right-click > Copy image in your browser), then click this">
        <Button size="xs" variant="default" loading={busy} leftSection={<IconClipboard size={14} />} onClick={() => void add('clipboard')}>
          Paste logo
        </Button>
      </Tooltip>
      <TextInput
        size="xs"
        w={230}
        label="Logo from a link"
        placeholder="https://liquipedia.net/commons/images/…png"
        value={link}
        onChange={(e) => setLink(e.currentTarget.value)}
        onKeyDown={(e) => e.key === 'Enter' && link.trim() && void add('url')}
        rightSection={
          link.trim() ? (
            <Button size="compact-xs" variant="light" loading={busy} onClick={() => void add('url')}>
              Get
            </Button>
          ) : undefined
        }
        rightSectionWidth={link.trim() ? 52 : undefined}
      />
    </Group>
  );
}

/** The parts of each graphic whose character art you can zoom and move. */
const ART_PARTS: Record<StudioKind, Array<{ value: string; label: string }>> = {
  matchups: [{ value: 'players', label: 'Player art' }],
  results: [
    { value: 'champion', label: '1st place' },
    { value: 'rows', label: '2nd – 7th' },
  ],
  champion: [{ value: 'champion', label: 'Champion' }],
  leaderboard: [
    { value: 'rows', label: 'Rows & bars' },
    { value: 'cards', label: 'Qualified cards' },
    { value: 'slots', label: 'Qualifier diamonds' },
  ],
};

/** Zoom and move the character art of one part of the graphic (saved with the graphic, and in looks). */
function ArtTweaks({ kind, art, onChange, own }: { kind: StudioKind; art: Record<string, StudioArtTweak>; onChange: (art: Record<string, StudioArtTweak>) => void; own?: Array<{ value: string; label: string }> }) {
  const parts = own || ART_PARTS[kind] || [];
  const [part, setPart] = useState(parts[parts.length - 1]?.value || '');
  if (!parts.length) return null;
  const cur = art[part] || {};
  const put = (patch: StudioArtTweak) => {
    const next = { ...cur, ...patch };
    const clean: StudioArtTweak = {};
    if (next.zoom && Math.abs(next.zoom - 1) > 0.005) clean.zoom = Math.round(next.zoom * 100) / 100;
    if (next.dx && Math.abs(next.dx) > 0.002) clean.dx = Math.round(next.dx * 1000) / 1000;
    if (next.dy && Math.abs(next.dy) > 0.002) clean.dy = Math.round(next.dy * 1000) / 1000;
    const all = { ...art };
    if (Object.keys(clean).length) all[part] = clean;
    else delete all[part];
    onChange(all);
  };
  const changed = (v: string) => !!art[v] && Object.keys(art[v]).length > 0;
  const slider = (label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string, on: (v: number) => void, mark: number) => (
    <div style={{ flex: 1, minWidth: 150 }}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Slider size="xs" min={min} max={max} step={step} value={value} onChange={on} label={fmt} marks={[{ value: mark }]} />
    </div>
  );
  return (
    <div style={{ border: '1px solid var(--afgc-line-soft, #2a3350)', borderRadius: 8, padding: '8px 10px' }}>
      <Group gap={10} align="center" mb={6}>
        <Text size="xs" fw={700}>
          Character art
        </Text>
        <SegmentedControl size="xs" value={part} onChange={setPart} data={parts.map((x) => ({ value: x.value, label: changed(x.value) ? `${x.label} •` : x.label }))} />
        <Tooltip label="Back to the faces as framed">
          <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconArrowBackUp size={13} />} disabled={!changed(part)} onClick={() => put({ zoom: 1, dx: 0, dy: 0 })}>
            Reset
          </Button>
        </Tooltip>
      </Group>
      <Group gap={18} align="flex-end" wrap="wrap">
        {slider('Zoom', cur.zoom || 1, 0.5, 2.5, 0.02, (v) => `${Math.round(v * 100)}%`, (v) => put({ zoom: v }), 1)}
        {slider('Left ← → Right', cur.dx || 0, -0.6, 0.6, 0.01, (v) => (v === 0 ? 'centre' : `${v > 0 ? '→' : '←'} ${Math.round(Math.abs(v) * 100)}%`), (v) => put({ dx: v }), 0)}
        {slider('Up ↑ ↓ Down', cur.dy || 0, -0.6, 0.6, 0.01, (v) => (v === 0 ? 'centre' : `${v > 0 ? '↓' : '↑'} ${Math.round(Math.abs(v) * 100)}%`), (v) => put({ dy: v }), 0)}
      </Group>
      <Text size="xs" c="dimmed" mt={4}>
        Applies to every character in this part, on top of their face (Graphics › Crops › Face mode). Moves are in box widths / heights.
      </Text>
    </div>
  );
}

/** Saved looks: pick one to apply it, update it with what you see, or save a new one. The default one styles events you haven't styled yet. */
function Looks({ kind, prefs, onApply, autoApply }: { kind: StudioKind; prefs: StudioPrefs; onApply: (p: Partial<StudioPrefs>) => void; autoApply: boolean }) {
  const [looks, setLooks] = useState<StudioLook[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const applied = useRef(false);
  useEffect(() => {
    studioCall<StudioLook[]>('looks', kind)
      .then((l) => {
        setLooks(l);
        const def = l.find((x) => x.default);
        if (autoApply && def && !applied.current) {
          applied.current = true;
          setCurrent(def.name);
          onApply(def.prefs);
        }
      })
      .catch(() => setLooks([]));
  }, [kind]); // eslint-disable-line react-hooks/exhaustive-deps
  const snapshot = (): Partial<StudioPrefs> => {
    const { fresh: _f, ...rest } = prefs;
    return rest;
  };
  const save = async (n: string, asDefault?: boolean) => {
    try {
      const list = await studioCall<StudioLook[]>('saveLook', kind, { name: n, prefs: snapshot(), default: asDefault ?? looks.find((l) => l.name === n)?.default });
      setLooks(list);
      setCurrent(n);
      notifyOk(`Saved the look “${n}”.`);
    } catch (e) {
      notifyError(e);
    }
  };
  const cur = looks.find((l) => l.name === current);
  return (
    <Group gap={6} align="flex-end" wrap="wrap">
      <Select
        label="Saved look"
        size="xs"
        w={210}
        placeholder={looks.length ? 'Pick a look to apply' : 'No looks saved yet'}
        clearable
        value={current}
        data={looks.map((l) => ({ value: l.name, label: l.default ? `${l.name} (default)` : l.name }))}
        onChange={(v) => {
          setCurrent(v);
          const l = looks.find((x) => x.name === v);
          if (l) onApply(l.prefs);
        }}
      />
      {cur && (
        <Tooltip label={`Overwrite “${cur.name}” with the settings you see now`}>
          <Button size="xs" variant="default" leftSection={<IconDeviceFloppy size={14} />} onClick={() => void save(cur.name)}>
            Update look
          </Button>
        </Tooltip>
      )}
      {naming ? (
        <TextInput
          size="xs"
          w={180}
          autoFocus
          placeholder="Name, then Enter"
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          onBlur={() => !name.trim() && setNaming(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setNaming(false);
            if (e.key === 'Enter' && name.trim()) {
              void save(name.trim());
              setNaming(false);
              setName('');
            }
          }}
        />
      ) : (
        <Button size="xs" variant="default" onClick={() => setNaming(true)}>
          Save as new look…
        </Button>
      )}
      {cur && (
        <Tooltip label={cur.default ? 'Default for events you haven\'t styled yet (click to stop)' : 'Use this look for events you haven\'t styled yet'}>
          <ActionIcon
            variant="subtle"
            color="yellow"
            onClick={() =>
              void studioCall<StudioLook[]>('defaultLook', kind, cur.default ? null : cur.name)
                .then(setLooks)
                .catch(notifyError)
            }
          >
            {cur.default ? <IconStarFilled size={16} /> : <IconStar size={16} />}
          </ActionIcon>
        </Tooltip>
      )}
      {cur && (
        <Tooltip label={`Delete the look “${cur.name}”`}>
          <ActionIcon
            variant="subtle"
            color="red"
            onClick={() =>
              void studioCall<StudioLook[]>('deleteLook', kind, cur.name)
                .then((l) => {
                  setLooks(l);
                  setCurrent(null);
                })
                .catch(notifyError)
            }
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Tooltip>
      )}
    </Group>
  );
}

export default function GraphicStudio(p: GraphicStudioProps) {
  const [prefs, setPrefs] = useState<StudioPrefs>(p.prefs);
  const [fonts, setFonts] = useState<{ css: string; missing: string[] }>({ css: '', missing: [] });
  const [bgArt, setBgArt] = useState('');
  const [themeArt, setThemeArt] = useState('');
  const [showPoints, setShowPoints] = useState(true);
  const [page, setPage] = useState(0);
  // Pages to save: the first one unless you tick others.
  const [chosen, setChosen] = useState<number[]>([0]);
  const [busy, setBusy] = useState(false);
  const [lastFolder, setLastFolder] = useState('');
  const themeId: StudioThemeId = (prefs.theme && THEMES[prefs.theme as StudioThemeId] ? prefs.theme : p.suggestedTheme || 'afgc') as StudioThemeId;
  // The background picture's colours, for "Match the background".
  const [palette, setPalette] = useState<BgPalette | null>(null);
  const matching = !!(prefs.matchBackground && prefs.background && palette);
  const theme = useMemo(() => {
    const t = themed(themeId, prefs.accent);
    return matching && palette ? themeFromPalette(t, palette, prefs.accent) : t;
  }, [themeId, prefs.accent, matching, palette]);
  const layout: LayoutId = (p.layouts && prefs.layout ? prefs.layout : theme.layout) as LayoutId;

  useEffect(() => setPrefs(p.prefs), [p.prefsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    fontsFor(themeId)
      .then((f) => live && setFonts(f))
      .catch(() => live && setFonts({ css: '', missing: [] }));
    themeArtFor(themeId).then((a) => live && setThemeArt(a));
    return () => {
      live = false;
    };
  }, [themeId]);

  useEffect(() => {
    let live = true;
    if (!prefs.background) {
      setBgArt('');
      return;
    }
    studioCall<Record<string, StudioArt>>('assets', [{ key: 'bg', kind: 'file', path: prefs.background }])
      .then((r) => live && setBgArt(r.bg?.url || ''))
      .catch(() => live && setBgArt(''));
    return () => {
      live = false;
    };
  }, [prefs.background]);
  useEffect(() => {
    let live = true;
    if (!bgArt) {
      setPalette(null);
      return;
    }
    backgroundPalette(bgArt)
      .then((pal) => live && setPalette(pal))
      .catch(() => live && setPalette(null));
    return () => {
      live = false;
    };
  }, [bgArt]);

  // Remember choices (a moment after the last change).
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const id = setTimeout(() => void studioCall('savePrefs', p.prefsKey, prefs).catch(() => undefined), 600);
    return () => clearTimeout(id);
  }, [prefs, p.prefsKey]);

  const backdrop: Backdrop = { texture: p.texture, art: themeArt, image: bgArt, imageOpacity: prefs.backgroundOpacity };
  const args = (embed: boolean): BuildArgs => ({ theme, layout, fontsCss: embed ? fonts.css : '', backdrop, title: prefs.title, note: (prefs.note || '').trim(), showPoints, showEntrants: !prefs.hideEntrants, showDate: !prefs.hideDate, showHashtag: !prefs.hideHashtag, mainsOnly: !!prefs.usageMains, showZeros: !!prefs.usageZeros, championStyle: prefs.championStyle || '', resultsStyle: prefs.resultsStyle || '' });
  // Draws with your character art tweaks for this graphic (zoom / move per part).
  const buildWith = (a: BuildArgs) => {
    setArtTweaks(prefs.art);
    try {
      return p.build(a);
    } finally {
      setArtTweaks(null);
    }
  };
  const artKey = JSON.stringify(prefs.art || {});

  const [built, error] = useMemo(() => {
    try {
      return [buildWith(args(true)), ''] as const;
    } catch (e) {
      return [[] as Array<{ name: string; svg: string }>, (e as Error)?.message || String(e)] as const;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.build, theme, layout, fonts.css, bgArt, themeArt, prefs.backgroundOpacity, prefs.title, prefs.note, showPoints, prefs.hideEntrants, prefs.hideDate, prefs.hideHashtag, prefs.usageMains, prefs.usageZeros, prefs.championStyle, prefs.resultsStyle, p.texture, artKey]);

  // Black-and-white character art: grey copies swapped in as they're made.
  const [grayTick, setGrayTick] = useState(0);
  const [pages, grayMissing] = useMemo(() => {
    if (!prefs.bwArt) return [built, [] as string[]] as const;
    const missing = new Set<string>();
    const list = built.map((pg) => {
      const r = swapGray(pg.svg);
      r.missing.forEach((m) => missing.add(m));
      return { ...pg, svg: r.svg };
    });
    return [list, [...missing]] as const;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, prefs.bwArt, grayTick]);
  useEffect(() => {
    if (!grayMissing.length) return;
    let live = true;
    void prepareGray([...grayMissing]).then(() => live && setGrayTick((n) => n + 1));
    return () => {
      live = false;
    };
  }, [grayMissing]);

  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const list = pages.map((pg) => URL.createObjectURL(new Blob([pg.svg], { type: 'image/svg+xml' })));
    setUrls(list);
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, [pages]);

  // Adjust art: click a character in the preview, drag / scroll; saved to its face for every graphic.
  const [adjusting, setAdjusting] = useState(false);
  const [delta, setDelta] = useState<ArtDelta | null>(null);
  const [undo, setUndo] = useState<Array<{ rel: string; face: [number, number, number, number]; nudge: { dx?: number; dy?: number; zoom?: number } | null }>>([]);
  const clearOnRebuild = useRef(false);
  const marks = useMemo(() => (adjusting && pages[page] ? artMarks(pages[page].svg) : []), [adjusting, pages, page]);
  useEffect(() => {
    // the saved change is in the new drawing: drop the preview-only shift
    if (clearOnRebuild.current) {
      clearOnRebuild.current = false;
      setDelta(null);
    }
  }, [built]);
  const [liveUrl, setLiveUrl] = useState('');
  useEffect(() => {
    if (!delta || !pages[page]) {
      setLiveUrl('');
      return;
    }
    let url = '';
    const raf = requestAnimationFrame(() => {
      url = URL.createObjectURL(new Blob([patchSvg(pages[page].svg, delta)], { type: 'image/svg+xml' }));
      setLiveUrl(url);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
  }, [delta, pages, page]);
  const commitArt = async (d: ArtDelta) => {
    const prev = await studioCall<{ face: [number, number, number, number]; nudge: { dx?: number; dy?: number; zoom?: number } | null }>('adjustFace', d.rel, { dx: d.dx, dy: d.dy, zoom: d.q });
    setUndo((u) => [...u.slice(-29), { rel: d.rel, ...prev }]);
    clearOnRebuild.current = true;
    facesChanged();
  };
  const undoArt = async () => {
    const last = undo[undo.length - 1];
    if (!last) return;
    try {
      await studioCall('saveFace', last.rel, last.face, last.nudge);
      setUndo((u) => u.slice(0, -1));
      setDelta(null);
      facesChanged();
    } catch (e) {
      notifyError(e, 'Could not undo');
    }
  };
  useEffect(() => {
    if (page >= pages.length) setPage(0);
    setChosen((c) => {
      const ok = c.filter((i) => i < pages.length);
      return ok.length ? ok : [0];
    });
  }, [pages.length, page]);

  const set = (patch: Partial<StudioPrefs>) => setPrefs((x) => ({ ...x, ...patch }));

  const pickTheme = (id: StudioThemeId) => {
    set({ theme: id });
    if (p.tour) void studioCall('saveTourTheme', p.tour, id).catch(() => undefined);
  };

  const pickBackground = async () => {
    try {
      const file = await studioCall<string | null>('pickImage');
      // A new picture is matched by default, and shown at full strength.
      if (file) set({ background: file, matchBackground: true, backgroundOpacity: Math.max(prefs.backgroundOpacity, 0.9) });
    } catch (e) {
      notifyError(e);
    }
  };

  const save = async (withSvg = false) => {
    setBusy(true);
    try {
      const withFonts = buildWith(args(true));
      const plain = withSvg ? buildWith(args(false)) : [];
      const bw = (svg: string) => (prefs.bwArt ? grayGraphic(svg) : Promise.resolve(svg));
      const out = [];
      const keep = withFonts.length > 1 ? [...chosen].sort((a, b) => a - b) : [0];
      for (const i of keep) if (withFonts[i]) out.push({ name: withFonts[i].name, png: await svgToPng(await bw(withFonts[i].svg)), svg: withSvg ? affinityFonts(await bw(plain[i]?.svg || '')) : '' });
      const res = await studioCall<{ folder: string; files: string[] }>('export', p.kind, p.fileTitle, out, p.place);
      setLastFolder(res.folder);
      notifyOk(`Saved ${out.length} image${out.length === 1 ? '' : 's'}${withSvg ? ' (PNG + SVG for Affinity)' : ''}.`, 'Graphic saved');
    } catch (e) {
      notifyError(e, 'Could not save the images');
    } finally {
      setBusy(false);
    }
  };

  const copyPost = async () => {
    try {
      const text = await p.post!({ layout, note: (prefs.note || '').trim(), showHashtag: !prefs.hideHashtag, mainsOnly: !!prefs.usageMains, showPoints });
      await navigator.clipboard.writeText(text);
      notifyOk('The post is on your clipboard.', 'Copied');
    } catch (e) {
      notifyError(e);
    }
  };

  const groups = [...new Set(THEME_ORDER.map((id) => THEMES[id].group))];
  const themeData = groups.map((g) => ({
    group: g,
    items: THEME_ORDER.filter((id) => THEMES[id].group === g).map((id) => ({ value: id, label: `${THEMES[id].name}${id === p.suggestedTheme && !prefs.theme ? ' (this event)' : ''}` })),
  }));
  const placeholder = typeof p.titlePlaceholder === 'function' ? p.titlePlaceholder(layout) : p.titlePlaceholder;

  // A saved look replaces what's on screen (fields it doesn't have go back to the defaults).
  const applyLook = (l: Partial<StudioPrefs>) =>
    setPrefs((x) => ({ ...x, theme: '', accent: '', background: '', backgroundOpacity: 0.35, matchBackground: false, bwArt: false, title: '', layout: '', art: {}, championStyle: '', resultsStyle: '', ...l, note: x.note, fresh: false }));

  return (
    <Stack gap={10}>
      <Looks key={`${p.kind}|${p.prefsKey}`} kind={p.kind} prefs={prefs} onApply={applyLook} autoApply={!!p.prefs.fresh} />
      <Group gap={10} align="flex-end" wrap="wrap">
        <Select label={matching ? 'Style (fonts and shapes)' : 'Theme'} size="xs" w={290} allowDeselect={false} value={themeId} data={themeData} onChange={(v) => v && pickTheme(v as StudioThemeId)} />
        {p.layouts && (
          <Select
            label="Layout"
            size="xs"
            w={250}
            allowDeselect={false}
            value={prefs.layout || ''}
            data={[{ value: '', label: `Theme's own (${LAYOUT_NAMES[theme.layout].replace(/ \(.*\)$/, '')})` }, ...(Object.keys(LAYOUT_NAMES) as LayoutId[]).map((id) => ({ value: id, label: LAYOUT_NAMES[id] }))]}
            onChange={(v) => set({ layout: (v || '') as StudioLayout })}
          />
        )}
        <ColorInput
          label="Accent colour"
          size="xs"
          w={160}
          placeholder={THEMES[themeId].c.accent}
          value={prefs.accent}
          onChange={(v) => set({ accent: v })}
          rightSection={
            prefs.accent ? (
              <Tooltip label="Back to the theme colour">
                <IconX size={14} style={{ cursor: 'pointer' }} onClick={() => set({ accent: '' })} />
              </Tooltip>
            ) : undefined
          }
        />
        <TextInput label="Title" size="xs" w={200} placeholder={placeholder} value={prefs.title} onChange={(e) => set({ title: e.currentTarget.value })} />
        {p.noteField && <TextInput label="Note on the graphic" size="xs" w={320} placeholder="A line above the footer (optional)" value={prefs.note || ''} onChange={(e) => set({ note: e.currentTarget.value })} />}
        <Group gap={6} align="flex-end">
          <Button size="xs" variant="default" leftSection={<IconPhoto size={14} />} onClick={() => void pickBackground()}>
            {prefs.background ? 'Change background' : 'Background picture…'}
          </Button>
          {prefs.background && (
            <Button size="xs" variant="subtle" color="gray" onClick={() => set({ background: '' })}>
              Remove
            </Button>
          )}
        </Group>
        {prefs.background && (
          <Stack gap={4} mb={2}>
            <Switch
              size="xs"
              label="Colours from the picture"
              checked={!!prefs.matchBackground}
              onChange={(e) => set({ matchBackground: e.currentTarget.checked, ...(e.currentTarget.checked && prefs.backgroundOpacity < 0.6 ? { backgroundOpacity: 0.9 } : {}) })}
            />
            {matching && (
              <Group gap={4}>
                {[theme.bg || '', theme.c.accent, theme.c.accent2, theme.c.muted].filter((x) => /^#/.test(x)).map((col, i) => (
                  <Tooltip key={`${col}${i}`} label={['Ground', 'Accent', 'Second colour', 'Soft text'][i] || col}>
                    <div style={{ width: 16, height: 16, borderRadius: 3, background: col, border: '1px solid rgba(255,255,255,0.25)' }} />
                  </Tooltip>
                ))}
                {!palette?.accent && (
                  <Text size="xs" c="dimmed">
                    No strong colour in the picture — set an accent colour.
                  </Text>
                )}
              </Group>
            )}
          </Stack>
        )}
        {prefs.background && (
          <div style={{ width: 150 }}>
            <Text size="xs" c="dimmed">
              Picture strength
            </Text>
            <Slider size="xs" min={0.1} max={1} step={0.05} value={prefs.backgroundOpacity} onChange={(v) => set({ backgroundOpacity: v })} label={(v) => `${Math.round(v * 100)}%`} />
          </div>
        )}
        <Switch size="xs" label="Black-and-white art" checked={!!prefs.bwArt} onChange={(e) => set({ bwArt: e.currentTarget.checked })} mb={6} />
        {p.logo && <LogoButtons logo={p.logo} />}
        {(typeof p.showPointsToggle === 'function' ? p.showPointsToggle(layout) : p.showPointsToggle) && <Switch size="xs" label="Show tour points" checked={showPoints} onChange={(e) => setShowPoints(e.currentTarget.checked)} mb={6} />}
        {p.kind === 'results' && (
          <Select
            size="xs"
            label="Style"
            mb={8}
            value={prefs.resultsStyle || ''}
            onChange={(v) => set({ resultsStyle: v || '' })}
            allowDeselect={false}
            data={[
              { value: '', label: 'Standard (champion left, 2nd–7th rows)' },
              { value: 'podium', label: 'Podium (big 1st, 2nd & 3rd cards, rows)' },
            ]}
          />
        )}
        {p.kind === 'champion' && (
          <Select
            size="xs"
            label="Style"
            mb={8}
            value={prefs.championStyle || ''}
            onChange={(v) => set({ championStyle: v || '' })}
            allowDeselect={false}
            data={[
              { value: '', label: 'Panel (title left, name card)' },
              { value: 'split', label: 'Split (logos left, name right over a line)' },
              { value: 'poster', label: 'Poster (big game name, faded CHAMPION)' },
              { value: 'banner', label: 'Banner (art centred, banner at the bottom)' },
              { value: 'marquee', label: 'Marquee (giant CHAMPION behind the art)' },
            ]}
          />
        )}
        {p.entrantsToggle && <Switch size="xs" label="Show entrant count" checked={!prefs.hideEntrants} onChange={(e) => set({ hideEntrants: !e.currentTarget.checked })} mb={6} />}
        {p.entrantsToggle && <Switch size="xs" label="Show date" checked={!prefs.hideDate} onChange={(e) => set({ hideDate: !e.currentTarget.checked })} mb={6} />}
        {p.kind === 'leaderboard' && layout === 'usage' && (
          <>
          <Switch size="xs" label="Mains only (each player's first character; adds up to 100%)" checked={!!prefs.usageMains} onChange={(e) => set({ usageMains: e.currentTarget.checked })} mb={6} />
          <Switch size="xs" label="Show characters nobody uses (0)" checked={!!prefs.usageZeros} onChange={(e) => set({ usageZeros: e.currentTarget.checked })} mb={6} />
          </>
        )}
        {p.hashtagToggle && <Switch size="xs" label="Show hashtag" checked={!prefs.hideHashtag} onChange={(e) => set({ hideHashtag: !e.currentTarget.checked })} mb={6} />}
      </Group>

      <ArtTweaks key={p.kind} kind={p.kind} own={p.artParts} art={prefs.art || {}} onChange={(art) => set({ art })} />

      {fonts.missing.length > 0 && (
        <Alert color="yellow" icon={<IconAlertTriangle size={16} />} p="xs">
          <Text size="xs">Missing from your Font folder: {fonts.missing.join(', ')}. The preview uses a stand-in font.</Text>
        </Alert>
      )}
      {(p.warnings || []).map((w) => (
        <Alert key={w} color="yellow" icon={<IconAlertTriangle size={16} />} p="xs">
          <Text size="xs">{w}</Text>
        </Alert>
      ))}
      {error && (
        <Alert color="red" icon={<IconAlertTriangle size={16} />} p="xs">
          <Text size="xs">The preview couldn't be drawn: {error}</Text>
        </Alert>
      )}

      <Group gap={8} justify="space-between">
        <Group gap={8}>
          <Tooltip label="Click a character in the preview, drag to move it, scroll to zoom (Shift = faster), arrow keys to nudge. Saved for that character on every graphic." multiline w={300}>
            <Button size="xs" variant={adjusting ? 'filled' : 'default'} leftSection={<IconHandMove size={14} />} onClick={() => setAdjusting((a) => !a)}>
              {adjusting ? 'Adjusting art' : 'Adjust art'}
            </Button>
          </Tooltip>
          {adjusting && (
            <Button size="xs" variant="subtle" leftSection={<IconArrowBackUp size={14} />} disabled={!undo.length} onClick={() => void undoArt()}>
              Undo
            </Button>
          )}
        </Group>
        {adjusting && (
          <Text size="xs" c="dimmed">
            Click a character · drag to move · scroll to zoom · saved for every graphic
          </Text>
        )}
      </Group>
      <div style={{ position: 'relative', borderRadius: 8, overflow: 'hidden', border: `1px solid ${adjusting ? '#ffd43b' : 'var(--afgc-line-soft, #2a3350)'}`, background: '#0b0f1c', aspectRatio: '16 / 9' }}>
        {(liveUrl || urls[page]) && <img src={liveUrl || urls[page]} alt="Preview" draggable={false} style={{ width: '100%', height: '100%', display: 'block' }} />}
        {adjusting && <AdjustLayer marks={marks} delta={delta} setDelta={setDelta} commit={commitArt} />}
      </div>

      <Group justify="space-between">
        <Group gap={8}>
          {pages.length > 1 && <SegmentedControl size="xs" value={String(page)} onChange={(v) => setPage(Number(v))} data={pages.map((pg, i) => ({ value: String(i), label: pg.name.replace(/^.* - /, '') || `Page ${i + 1}` }))} />}
          <Badge variant="light">{THEMES[themeId].name}</Badge>
        </Group>
        <Group gap={8}>
          <Tooltip label="Open the folder with the saved images">
            <Button size="xs" variant="default" leftSection={<IconFolder size={14} />} onClick={() => void studioCall('openFolder', lastFolder, p.kind).catch(notifyError)}>
              Folder
            </Button>
          </Tooltip>
          {p.post && (
            <Tooltip label="Copy the post that goes with this graphic">
              <Button size="xs" variant="default" leftSection={<IconClipboard size={14} />} onClick={() => void copyPost()}>
                Copy post
              </Button>
            </Tooltip>
          )}
          <SaveButton label={pages.length > 1 ? `Save ${chosen.length} page${chosen.length === 1 ? '' : 's'}` : 'Save image'} loading={busy} disabled={!pages.length} onSave={(svg) => void save(svg)} />
        </Group>
      </Group>
      {pages.length > 1 && (
        <Group gap={14}>
          <Text size="xs" c="dimmed">
            Pages to save:
          </Text>
          {pages.map((pg, i) => (
            <Checkbox
              key={i}
              size="xs"
              label={pg.name.replace(/^.* - /, '') || `Page ${i + 1}`}
              checked={chosen.includes(i)}
              onChange={(e) => {
                const on = e.currentTarget.checked;
                setChosen((c) => (on ? [...c, i] : c.length > 1 ? c.filter((x) => x !== i) : c));
              }}
            />
          ))}
        </Group>
      )}
      <Text size="xs" c="dimmed">
        Saves 1920×1080 PNGs for posting and SVGs you can open in Affinity: Top 8 graphics in the event's own folder (Exports\Events\year\date event), leaderboards in Exports\Leaderboards\circuit\date. Install the theme fonts (Font folder, the static files) to edit the SVG text in Affinity.
      </Text>
    </Stack>
  );
}
