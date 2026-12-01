// src/renderer/pages/UpcomingPage.tsx
//
// Upcoming Event graphic: paste a start.gg link, check what the app sorted
// out, type the stream schedule in the venue's time, save the images.
import SaveButton from '../studio/SaveButton';
import { affinityFonts } from '../studio/affinityfonts';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionIcon,
  Alert,
  Autocomplete,
  Badge,
  Button,
  Chip,
  ColorInput,
  Group,
  Loader,
  SegmentedControl,
  Slider,
  Menu,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
  Tooltip,
} from '@mantine/core';
import { IconAlertTriangle, IconArrowDown, IconArrowUp, IconFolder, IconPlus, IconRefresh, IconTrash } from '@tabler/icons-react';
import type { UpcomingChannel, UpcomingEvent, UpcomingRecent, UpcomingRole, UpcomingScheduleStyle, UpcomingState, UpcomingStatics, UpcomingStream, UpcomingTour } from '../../shared/upcoming';
import type { StudioArt, StudioRosterEntry } from '../../shared/studio';
import CharacterPicker from '../studio/CharacterPicker';
import { studioCall, useFacesVersion } from '../studio/GraphicStudio';
import { grayscale, logoColor } from '../upcoming/colors';
import { backgroundPalette, type BgPalette } from '../studio/palette';
import { cleanError } from '../lib/api';
import { upcomingPost } from '../lib/graphic-posts';
import { notifyError, notifyOk } from '../lib/app-context';
import { useDebounced } from '../lib/hooks';
import { PageHeader, Panel } from '../components/ui';
import { buildUpcoming, gameColors, withAdjust, type UpcomingArt } from '../upcoming/build';
import { framedArt } from '../studio/kit';
import { localDays, offsetMinutes, weekdayShort, ZONE_CHOICES } from '../upcoming/time';

function call<T>(method: string, ...args: unknown[]): Promise<T> {
  return window.afgc.invoke<T>(`upcoming:${method}`, ...args).catch((e: unknown) => {
    throw new Error(cleanError(e));
  });
}

const ROLE_OPTIONS: Array<{ value: UpcomingRole; label: string }> = [
  { value: 'main', label: 'Main game' },
  { value: 'side', label: 'Side game' },
  { value: 'hidden', label: 'Hidden' },
];

const TOUR_OPTIONS = [
  { value: 'none', label: 'Not a tour stop' },
  { value: 'awt', label: 'Arc World Tour' },
  { value: 'gbvs', label: 'GBVS World Tour' },
  { value: 'other', label: 'Other tour' },
];

const TOUR_TEXT: Record<string, string[]> = {
  awt: ['ARC WORLD TOUR · PLATINUM+ EVENT', 'ARC WORLD TOUR · PLATINUM EVENT', 'ARC WORLD TOUR · GOLD+ EVENT', 'ARC WORLD TOUR · GOLD EVENT', 'ARC WORLD TOUR · SILVER EVENT'],
  gbvs: ['GBVS WORLD TOUR · 5★ EVENT', 'GBVS WORLD TOUR · 4★ EVENT', 'GBVS WORLD TOUR · 3★ EVENT', 'GBVS WORLD TOUR · 2★ EVENT'],
  other: [],
};

const STAKES = [
  'WINNER QUALIFIES FOR THE ARC WORLD TOUR FINALS',
  'TOP 2 QUALIFY FOR THE FINALS · THE ONLY 2 NORTH AMERICAN SPOTS',
  'WINNER QUALIFIES FOR THE GBVS CYGAMES CUP',
  'TOUR POINTS FOR THE TOP 8',
];

const PHASES = ['FULL BRACKET', 'POOLS', 'TOP 48', 'TOP 32', 'TOP 24', 'TOP 16', 'TOP 8', 'POOLS → TOP 8', 'TOP 6', 'POOLS → TOP 6', 'TOP 4', 'POOLS → TOP 4', 'FINALS'];

/** "6pm", "18", "1800", "18:30" → "18:00" / "18:30". Empty stays empty. */
function normTime(s: string): string {
  const t = s.trim().toLowerCase();
  if (!t) return '';
  const m = /^(\d{1,2})(?::?(\d{2}))?\s*(am|pm|a|p)?$/.exec(t.replace(/\s+/g, ''));
  if (!m) return s;
  let h = Number(m[1]);
  const mi = Number(m[2] || 0);
  const ap = m[3];
  if (ap?.startsWith('p') && h < 12) h += 12;
  if (ap?.startsWith('a') && h === 12) h = 0;
  if (h > 24 || mi > 59) return s;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

const TIME_OK = /^([01]?\d|2[0-4]):[0-5]\d$/;
const mins = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** A friendly "this might not be right" note for a stream block, or ''. */
function rowProblem(r: UpcomingStream, days: string[]): string {
  const start = normTime(r.start || '');
  const end = normTime(r.end || '');
  if (!r.day) return 'Pick a day.';
  if (days.length && !days.includes(r.day)) return "That day isn't during the event.";
  if (!start) return 'Needs a start time.';
  if (!TIME_OK.test(start)) return `"${r.start}" doesn't look like a time — try 18:00 or 6pm.`;
  if (end && !TIME_OK.test(end)) return `"${r.end}" doesn't look like a time — try 21:00 or 9pm.`;
  if (!r.eventKey && !r.title) return 'No game picked — the line will be blank.';
  if (!r.channel) return 'No stream picked.';
  if (end) {
    const a = mins(start);
    const b = mins(end);
    if (b === a) return 'Starts and ends at the same time.';
    if (b < a && b !== 0) return `Ends before it starts — fine only if it really runs past midnight (${start} → ${end} next day).`;
    const len = (b <= a ? b + 1440 : b) - a;
    if (len > 12 * 60) return `That's a ${Math.round(len / 60)}-hour block — typo?`;
  }
  return '';
}

const newId = () => `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export async function renderPng(svg: string, width = 1920, height = 1080): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The graphic could not be drawn.'));
      img.src = url;
    });
    try {
      await img.decode();
    } catch {
      /* already decoded */
    }
    // A moment for the embedded fonts.
    await new Promise((r) => setTimeout(r, 120));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No canvas to draw on.');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

export default function UpcomingPage({ embedded = false }: { embedded?: boolean }) {
  const [input, setInput] = useState('');
  const [extras, setExtras] = useState('');
  const [state, setState] = useState<UpcomingState | null>(null);
  const [loading, setLoading] = useState(false);
  const [statics, setStatics] = useState<UpcomingStatics | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  // Logo path -> its main colour; event key -> featured character art (colour + black and white).
  const [logoColors, setLogoColors] = useState<Record<string, string>>({});
  const [art, setArt] = useState<Record<string, UpcomingArt>>({});
  // Your background picture (full size) and its colours.
  const [bgUrl, setBgUrl] = useState('');
  const [bgPalette, setBgPalette] = useState<BgPalette | null>(null);
  const [recent, setRecent] = useState<UpcomingRecent[]>([]);
  const [tab, setTab] = useState<'games' | 'info' | 'schedule'>('games');
  const [showHidden, setShowHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [lastFolder, setLastFolder] = useState('');
  const loadedOnce = useRef(false);

  useEffect(() => {
    call<UpcomingRecent[]>('recent').then(setRecent).catch(() => undefined);
  }, []);

  const load = async (target: string, opts: { refresh?: boolean; sources?: string[] } = {}) => {
    if (!target.trim()) return;
    setLoading(true);
    try {
      const s = await call<UpcomingState>('load', target, opts);
      setState(s);
      setInput(`start.gg/tournament/${s.slug}`);
      setExtras((s.sources || []).map((x) => `start.gg/tournament/${x}`).join('\n'));
      loadedOnce.current = true;
      call<UpcomingRecent[]>('recent').then(setRecent).catch(() => undefined);
    } catch (e) {
      notifyError(e, 'Couldn’t load that tournament');
    } finally {
      setLoading(false);
    }
  };

  // Pictures that don't depend on the tournament, plus the venue's flag.
  useEffect(() => {
    if (!state) return;
    call<UpcomingStatics>('statics', state.countryCode).then(setStatics).catch((e) => notifyError(e));
  }, [state?.countryCode, state?.slug]); // eslint-disable-line react-hooks/exhaustive-deps

  // Logos as data URLs (fetched once each).
  const logoKey = state ? [state.logo, ...state.events.map((e) => e.logo)].join('|') : '';
  useEffect(() => {
    if (!state) return;
    const need = [...new Set([state.logo, ...state.events.map((e) => e.logo)].filter((p) => p && !(p in images)))];
    if (!need.length) return;
    call<Record<string, string>>('assets', need)
      .then((got) => setImages((m) => ({ ...m, ...got })))
      .catch(() => undefined);
  }, [logoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each game's colour, read from its logo once the logo is loaded.
  useEffect(() => {
    if (!state) return;
    let live = true;
    const todo = [...new Set(state.events.map((e) => e.logo))].filter((p) => p && images[p] && !(p in logoColors));
    if (!todo.length) return;
    void Promise.all(todo.map((p) => logoColor(images[p]).catch(() => ''))).then((list) => {
      if (live) setLogoColors((m) => ({ ...m, ...Object.fromEntries(todo.map((p, i) => [p, list[i]])) }));
    });
    return () => {
      live = false;
    };
  }, [logoKey, images]); // eslint-disable-line react-hooks/exhaustive-deps

  // Featured characters: the art framed on the face, plus a black-and-white copy.
  const faces = useFacesVersion();
  // A default featured character for each game, picked once and saved (change it any time):
  // last edition's champion's character (Liquipedia), else the game's most-played one.
  const needDefault = state ? state.events.filter((e) => !e.featured && !e.featuredAuto && e.gameName && (e.role === 'main' || e.role === 'side')) : [];
  const needKey = state ? `${state.slug}:${needDefault.map((e) => e.key).join('|')}` : '';
  useEffect(() => {
    if (!state || !needDefault.length) return;
    let live = true;
    const slug = state.slug;
    call<Record<string, { character: string; note: string }>>(
      'defaultFeatured',
      { name: state.name || state.title, startAt: state.startAt },
      needDefault.map((e) => ({ key: e.key, gameId: e.gameId, gameName: e.gameName, short: e.short }))
    )
      .then((m) => {
        if (!live) return;
        const keys = new Set(needDefault.map((e) => e.key));
        setState((s) =>
          s && s.slug === slug
            ? {
                ...s,
                events: s.events.map((e) =>
                  keys.has(e.key) && !e.featured && !e.featuredAuto
                    ? { ...e, featuredAuto: true, featured: m[e.key]?.character || '', featuredNote: m[e.key] ? m[e.key].note : '' }
                    : e
                ),
              }
            : s
        );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [needKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const featOf = (e: UpcomingEvent) => e.featured || '';
  const artKey = state ? state.events.map((e) => (featOf(e) ? `${e.key}=${e.gameName}/${featOf(e)}` : '')).filter(Boolean).join('|') : '';
  useEffect(() => {
    if (!state) return;
    let live = true;
    const want = state.events.filter((e) => featOf(e) && e.gameName);
    if (!want.length) {
      setArt({});
      return;
    }
    studioCall<Record<string, StudioArt>>('assets', want.map((e) => ({ key: e.key, kind: 'character', game: e.gameName, character: featOf(e) })))
      .then(async (got) => {
        const out: Record<string, UpcomingArt> = {};
        for (const e of want) {
          const a = got[e.key];
          if (!a?.url) continue;
          const bwUrl = await grayscale(a.url).catch(() => '');
          out[e.key] = { color: a, bw: bwUrl ? { ...a, url: bwUrl, crops: undefined } : undefined };
        }
        if (live) setArt(out);
      })
      .catch(() => live && setArt({}));
    return () => {
      live = false;
    };
  }, [artKey, faces]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let live = true;
    const file = state?.background || '';
    if (!file) {
      setBgUrl('');
      setBgPalette(null);
      return;
    }
    studioCall<Record<string, StudioArt>>('assets', [{ key: 'bg', kind: 'file', path: file }])
      .then(async (r) => {
        const url = r.bg?.url || '';
        const pal = url ? await backgroundPalette(url).catch(() => null) : null;
        if (live) {
          setBgUrl(url);
          setBgPalette(pal);
        }
      })
      .catch(() => live && setBgUrl(''));
    return () => {
      live = false;
    };
  }, [state?.background]);
  const pickBackground = async () => {
    try {
      const file = await studioCall<string | null>('pickImage');
      if (file) patch({ background: file, matchBackground: true, backgroundOpacity: Math.max(state?.backgroundOpacity ?? 0.9, 0.9) });
    } catch (e) {
      notifyError(e);
    }
  };
  const swatches = useMemo(() => (state ? gameColors(state.events, logoColors) : {}), [state, logoColors]);

  // Autosave.
  const toSave = useDebounced(state, 800);
  useEffect(() => {
    if (toSave) call('save', toSave).catch(() => undefined);
  }, [toSave]);

  // Preview.
  const preview = useDebounced(state, 250);
  // A problem in the preview shows as a warning instead of taking the whole screen down.
  const built = useMemo(() => {
    if (!preview || !statics) return null;
    try {
      return buildUpcoming({ state: preview, statics, images, embedFonts: true, colors: logoColors, art, background: bgUrl, palette: bgPalette });
    } catch (err) {
      return { pages: [], layout: 'feature' as const, warnings: [`The preview couldn't be drawn: ${(err as Error)?.message || err}. Check the last thing you typed.`] };
    }
  }, [preview, statics, images, logoColors, art, bgUrl, bgPalette]);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    if (!built) {
      setUrls([]);
      return;
    }
    const list = built.pages.map((p) => URL.createObjectURL(new Blob([p.svg], { type: 'image/svg+xml' })));
    setUrls(list);
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, [built]);

  const patch = (p: Partial<UpcomingState>) => setState((s) => (s ? { ...s, ...p } : s));
  const patchEvent = (key: string, p: Partial<UpcomingEvent>) => setState((s) => (s ? { ...s, events: s.events.map((e) => (e.key === key ? { ...e, ...p } : e)) } : s));
  const move = (key: string, dir: -1 | 1) =>
    setState((s) => {
      if (!s) return s;
      const list = [...s.events].sort((a, b) => a.order - b.order);
      const i = list.findIndex((e) => e.key === key);
      const role = list[i]?.role;
      let j = i + dir;
      while (j >= 0 && j < list.length && list[j].role !== role) j += dir;
      if (i < 0 || j < 0 || j >= list.length) return s;
      const a = list[i].order;
      const b = list[j].order;
      return { ...s, events: s.events.map((e) => (e.key === list[i].key ? { ...e, order: b } : e.key === list[j].key ? { ...e, order: a } : e)) };
    });

  // Games you track, for the "Add a game" box; a game added by hand is kept through refreshes.
  const [gameList, setGameList] = useState<string[]>([]);
  useEffect(() => {
    call<Array<{ name: string }>>('gameList')
      .then((l) => setGameList([...new Set(l.map((g) => g.name))]))
      .catch(() => undefined);
  }, []);
  const [newGame, setNewGame] = useState('');
  const addGame = async () => {
    if (!state || !newGame.trim()) return;
    try {
      const ev = await call<UpcomingEvent>('newGame', state.slug, newGame.trim(), Math.max(0, ...state.events.map((e) => e.order)) + 1);
      setState((s) => (s ? { ...s, events: [...s.events, ev] } : s));
      setNewGame('');
    } catch (e) {
      notifyError(e);
    }
  };
  const removeGame = (key: string) => setState((s) => (s ? { ...s, events: s.events.filter((e) => e.key !== key), schedule: s.schedule.filter((r) => r.eventKey !== key) } : s));

  const pickLogo = async (key: string | null) => {
    const file = await call<string | null>('pickImage', statics?.gameLogos[0]?.path?.replace(/[\\/][^\\/]+$/, '') || undefined).catch((e) => {
      notifyError(e);
      return null;
    });
    if (!file) return;
    if (key === null) patch({ logo: file });
    else patchEvent(key, { logo: file });
  };

  const exportAll = async (withSvg = false) => {
    if (!state || !statics) return;
    setBusy(true);
    try {
      const withFonts = buildUpcoming({ state, statics, images, embedFonts: true, colors: logoColors, art, background: bgUrl, palette: bgPalette });
      const plain = withSvg ? buildUpcoming({ state, statics, images, embedFonts: false, colors: logoColors, art, background: bgUrl, palette: bgPalette }) : null;
      const pages = [];
      for (let i = 0; i < withFonts.pages.length; i++) {
        const pg = withFonts.pages[i];
        pages.push({ name: pg.name, png: await renderPng(pg.svg, pg.width, pg.height), svg: plain ? affinityFonts(plain.pages[i].svg) : '' });
      }
      const res = await call<{ folder: string; files: string[] }>('export', state.title || state.name, pages, state.startAt, state.timezone);
      setLastFolder(res.folder);
      notifyOk(`Saved ${pages.length} image${pages.length === 1 ? '' : 's'}${withSvg ? ' (PNG + SVG for Affinity)' : ''}.`, 'Graphic saved');
    } catch (e) {
      notifyError(e, 'Couldn’t save the graphic');
    } finally {
      setBusy(false);
    }
  };

  const sorted = useMemo(() => (state ? [...state.events].sort((a, b) => a.order - b.order) : []), [state]);
  // Same rule as the graphic: games you've marked non-anime never appear, not even in the hidden list.
  const shown = sorted.filter((e) => e.role !== 'hidden' && e.scope !== 'other');
  const hidden = sorted.filter((e) => e.role === 'hidden' && e.scope !== 'other');

  return (
    <div>
      {!embedded && (
        <PageHeader
          title="Upcoming events"
          subtitle="Paste a start.gg link. The app sorts the games you track, finds the tour stops and logos, and you add the stream schedule in the venue's time — every other time zone is worked out for you."
        />
      )}
      <Panel>
        <Group align="flex-end" gap="sm" wrap="nowrap">
          <TextInput
            style={{ flex: 1 }}
            label="start.gg tournament link"
            placeholder="https://www.start.gg/tournament/frosty-faustings-xix-2027/details"
            value={input}
            onChange={(e) => setInput(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void load(input);
            }}
          />
          <Button onClick={() => void load(input)} loading={loading}>
            Load
          </Button>
          {state && (
            <Tooltip label="Read start.gg again (entrants, new events). Your edits stay.">
              <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={() => void load(state.slug, { refresh: true })} loading={loading}>
                Refresh
              </Button>
            </Tooltip>
          )}
        </Group>
        {state && (
          <Group align="flex-end" gap="sm" mt="sm" wrap="nowrap">
            <Textarea
              style={{ flex: 1 }}
              autosize
              minRows={1}
              label="Side events or community brackets on another start.gg page (optional, one link per line)"
              placeholder="https://www.start.gg/tournament/vortex-gallery-at-frosty-faustings-xix-2027"
              value={extras}
              onChange={(e) => setExtras(e.currentTarget.value)}
            />
            <Button
              variant="default"
              onClick={() =>
                void load(state.slug, {
                  refresh: true,
                  sources: extras
                    .split(/\s+/)
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              loading={loading}
            >
              Add events
            </Button>
          </Group>
        )}
        {!state && recent.length > 0 && (
          <Group gap={6} mt="sm">
            <Text size="xs" c="dimmed">
              Recent:
            </Text>
            {recent.map((r) => (
              <Button key={r.slug} size="compact-xs" variant="light" onClick={() => void load(r.slug)}>
                {r.title}
              </Button>
            ))}
          </Group>
        )}
      </Panel>

      {loading && !state && (
        <Group mt="lg" gap="xs">
          <Loader size="sm" />
          <Text c="dimmed" size="sm">
            Reading start.gg…
          </Text>
        </Group>
      )}

      {state && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(520px, 1fr) minmax(460px, 1.05fr)', gap: 16, marginTop: 16, alignItems: 'start' }}>
          <div className="split-col">
            <SegmentedControl
              fullWidth
              value={tab}
              onChange={(v) => setTab(v as typeof tab)}
              data={[
                { value: 'games', label: `Games (${shown.length})` },
                { value: 'info', label: 'Event info' },
                { value: 'schedule', label: `Stream schedule (${state.schedule.length})` },
              ]}
              mb="sm"
            />
            {tab === 'games' && (
              <Stack gap={8}>
                {shown.length === 0 && (
                  <Alert color="yellow" icon={<IconAlertTriangle size={16} />}>
                    None of the games you track are here. Games you don't track yet are listed below — track them on the Games page or show one here.
                  </Alert>
                )}
                {shown.map((e) => (
                  <EventRow
                    key={e.key}
                    e={e}
                    slug={state.slug}
                    statics={statics}
                    images={images}
                    color={swatches[e.key] || ''}
                    art={art[e.key]}
                    artStyle={state.artStyle ?? 'bw'}
                    onChange={(p) => patchEvent(e.key, p)}
                    onMove={(d) => move(e.key, d)}
                    onPick={() => void pickLogo(e.key)}
                    onRemove={e.key.startsWith('custom-') ? () => removeGame(e.key) : undefined}
                  />
                ))}
                <Group gap={8} wrap="nowrap" align="flex-end" style={{ padding: '8px 10px', border: '1px dashed var(--afgc-line-soft)', borderRadius: 8 }}>
                  <Autocomplete
                    size="xs"
                    style={{ flex: 1 }}
                    label="Add a game"
                    description="For a game that isn’t a bracket on the start.gg page. Pick one you track or type any name."
                    placeholder="Game name"
                    data={gameList}
                    value={newGame}
                    onChange={setNewGame}
                    onKeyDown={(ev) => ev.key === 'Enter' && void addGame()}
                  />
                  <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} disabled={!newGame.trim()} onClick={() => void addGame()}>
                    Add
                  </Button>
                </Group>
                {hidden.length > 0 && (
                  <Button variant="subtle" size="xs" onClick={() => setShowHidden((v) => !v)}>
                    {showHidden ? 'Hide' : 'Show'} {hidden.length} hidden or not-yet-tracked event{hidden.length === 1 ? '' : 's'}
                  </Button>
                )}
                {showHidden &&
                  hidden.map((e) => (
                    <Group key={e.key} gap={8} wrap="nowrap" style={{ padding: '4px 10px', border: '1px dashed var(--afgc-line-soft)', borderRadius: 6 }}>
                      <Text size="sm" style={{ flex: 1 }} truncate>
                        {e.name} <Text span size="xs" c="dimmed">({e.gameName || 'no game'}{e.scope === 'unknown' ? ', not tracked yet' : ''})</Text>
                      </Text>
                      <Button size="compact-xs" variant="light" onClick={() => patchEvent(e.key, { role: e.autoRole && e.autoRole !== 'hidden' ? e.autoRole : e.teams ? 'side' : 'main' })}>
                        Show on graphic
                      </Button>
                    </Group>
                  ))}
              </Stack>
            )}
            {tab === 'info' && (
              <InfoTab state={state} images={images} patch={patch} onPickLogo={() => void pickLogo(null)} onPickBackground={() => void pickBackground()} bgUrl={bgUrl} palette={bgPalette} />
            )}
            {tab === 'schedule' && <ScheduleTab state={state} patch={patch} />}
          </div>

          <div className="split-col">
            <Panel
              title="Preview"
              actions={
                <>
                  {built && <Badge variant="light">{built.layout === 'feature' ? 'Feature layout' : 'Logo wall layout'}</Badge>}
                  <Tooltip label="Copy the post that goes with this graphic">
                    <Button
                      size="xs"
                      variant="default"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(upcomingPost(state))
                          .then(() => notifyOk('The post is on your clipboard.', 'Copied'))
                          .catch(notifyError)
                      }
                    >
                      Copy post
                    </Button>
                  </Tooltip>
                  <SaveButton label="Save images" loading={busy} disabled={!built || !built.pages.length} onSave={(svg) => void exportAll(svg)} />
                  <Tooltip label="Open the folder with the saved images">
                    <ActionIcon variant="default" onClick={() => void call('openFolder', lastFolder || undefined)}>
                      <IconFolder size={16} />
                    </ActionIcon>
                  </Tooltip>
                </>
              }
            >
              {!built && <Loader size="sm" />}
              {built?.warnings.map((w) => (
                <Alert key={w} color="yellow" icon={<IconAlertTriangle size={16} />} mb={8} p={8}>
                  <Text size="xs">{w}</Text>
                </Alert>
              ))}
              <Stack gap={10}>
                {urls.map((u, i) => (
                  <div key={u}>
                    {urls.length > 1 && (
                      <Text size="xs" c="dimmed" mb={4}>
                        Image {i + 1} of {urls.length}
                      </Text>
                    )}
                    <img src={u} alt="" style={{ width: '100%', display: 'block', borderRadius: 6, border: '1px solid var(--afgc-line-soft)' }} />
                  </div>
                ))}
              </Stack>
              <Text size="xs" c="dimmed" mt={8}>
                Saves 1920×1080 PNGs ({'1080×1350'} for vertical day pages) for posting and SVGs you can open in Affinity, in {statics?.exportsFolder || 'Exports\\Upcoming Events'}.
              </Text>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────── one event ───────────── */

function EventRow({
  e,
  slug,
  statics,
  images,
  color,
  art,
  artStyle,
  onChange,
  onMove,
  onPick,
  onRemove,
}: {
  e: UpcomingEvent;
  slug: string;
  statics: UpcomingStatics | null;
  images: Record<string, string>;
  /** The colour the schedule uses for this game (yours, or the one from its logo). */
  color: string;
  /** Its featured character's art, once loaded. */
  art?: UpcomingArt;
  artStyle: 'bw' | 'color' | 'mixed';
  onChange: (p: Partial<UpcomingEvent>) => void;
  onMove: (dir: -1 | 1) => void;
  onPick: () => void;
  /** Only for a game you added by hand. */
  onRemove?: () => void;
}) {
  const full = e.role === 'main' || e.role === 'side';
  // The game's roster for the featured character.
  const [roster, setRoster] = useState<StudioRosterEntry[]>([]);
  useEffect(() => {
    if (!full || !e.gameName) return;
    let live = true;
    studioCall<StudioRosterEntry[]>('roster', e.gameId, e.gameName)
      .then((r) => live && setRoster(r))
      .catch(() => live && setRoster([]));
    return () => {
      live = false;
    };
  }, [full, e.gameId, e.gameName]);
  const logoOptions = useMemo(() => {
    const list = (statics?.gameLogos || []).map((g) => ({ value: g.path, label: g.name }));
    if (e.logo && !list.some((l) => l.value === e.logo)) list.unshift({ value: e.logo, label: e.logo.split(/[\\/]/).pop() || e.logo });
    return [{ value: 'none', label: 'No logo (show the name)' }, ...list, { value: '__pick', label: 'Choose a file…' }];
  }, [statics, e.logo]);
  return (
    <div style={{ border: '1px solid var(--afgc-line-soft)', borderRadius: 8, padding: 10, background: 'var(--afgc-panel)' }}>
      <Group gap={10} wrap="nowrap" align="center">
        <div style={{ width: 92, height: 42, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000d2f', borderRadius: 4, flexShrink: 0 }}>
          {e.logo && images[e.logo] ? (
            <img src={images[e.logo]} alt="" style={{ maxWidth: 84, maxHeight: 36 }} />
          ) : (
            <Text size="xs" c="dimmed">
              No logo
            </Text>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" fw={650} truncate>
            {e.label}
          </Text>
          <Text size="xs" c="dimmed" truncate>
            {e.name}
            {e.entrants ? ` · ${e.entrants} entrants` : ''}
            {e.source && e.source !== slug ? ` · from ${e.source}` : ''}
          </Text>
        </div>
        <Select size="xs" w={128} data={ROLE_OPTIONS} value={e.role} allowDeselect={false} onChange={(v) => v && onChange({ role: v as UpcomingRole })} />
        <ActionIcon variant="subtle" aria-label="Move up" onClick={() => onMove(-1)}>
          <IconArrowUp size={16} />
        </ActionIcon>
        <ActionIcon variant="subtle" aria-label="Move down" onClick={() => onMove(1)}>
          <IconArrowDown size={16} />
        </ActionIcon>
        {onRemove && (
          <Tooltip label="Remove this game (you added it)">
            <ActionIcon variant="subtle" color="red" aria-label="Remove" onClick={onRemove}>
              <IconTrash size={16} />
            </ActionIcon>
          </Tooltip>
        )}
      </Group>
      <Group grow gap={8} mt={8} align="flex-end">
        <TextInput size="xs" label="Name on graphic" value={e.label} onChange={(ev) => onChange({ label: ev.currentTarget.value.toUpperCase() })} />
        <TextInput size="xs" label="Short name" value={e.short} onChange={(ev) => onChange({ short: ev.currentTarget.value.toUpperCase() })} />
        <Select
          size="xs"
          label="Logo"
          searchable
          data={logoOptions}
          value={e.logo || 'none'}
          allowDeselect={false}
          onChange={(v) => {
            if (v === '__pick') onPick();
            else onChange({ logo: !v || v === 'none' ? '' : v });
          }}
        />
        {onRemove && (
          <TextInput
            size="xs"
            label="Entrants"
            placeholder="Optional"
            value={e.entrants ? String(e.entrants) : ''}
            onChange={(ev) => onChange({ entrants: Math.max(0, parseInt(ev.currentTarget.value.replace(/\D/g, ''), 10) || 0) })}
          />
        )}
      </Group>
      {full && (
        <Group grow gap={8} mt={8} align="flex-end">
          <Select
            size="xs"
            label="Pro tour"
            data={TOUR_OPTIONS}
            value={e.tour || 'none'}
            allowDeselect={false}
            onChange={(v) => {
              const tour = (v === 'none' || !v ? '' : v) as UpcomingTour;
              const text = !tour ? '' : e.tourText && e.tour === tour ? e.tourText : tour === 'awt' ? 'ARC WORLD TOUR' : tour === 'gbvs' ? 'GBVS WORLD TOUR' : 'TOUR EVENT';
              onChange({ tour, tourText: text, stake: tour ? e.stake : '' });
            }}
          />
          <Autocomplete
            size="xs"
            label="Tour badge"
            disabled={!e.tour}
            data={TOUR_TEXT[e.tour || 'other'] || []}
            value={e.tourText}
            onChange={(v) => onChange({ tourText: v.toUpperCase() })}
          />
        </Group>
      )}
      {full && (
        <Group grow gap={8} mt={8} align="flex-end">
          <Autocomplete
            size="xs"
            label="What's at stake"
            placeholder="e.g. Winner qualifies for the Finals"
            disabled={!e.tour}
            data={STAKES}
            value={e.stake}
            onChange={(v) => onChange({ stake: v.toUpperCase() })}
          />
          <TextInput size="xs" label="Tag" placeholder="e.g. Saturday headliner" value={e.tag} onChange={(ev) => onChange({ tag: ev.currentTarget.value.toUpperCase() })} />
        </Group>
      )}
      {full && (
        <Group gap={12} mt={8} align="flex-end" wrap="nowrap">
          <div style={{ flex: 1, minWidth: 0 }}>
            <Text size="xs" fw={500} mb={4}>
              Featured character{' '}
              <Text span size="xs" c="dimmed">
                {e.featured && e.featuredNote ? `(default: ${e.featuredNote})` : '(art on the schedule)'}
              </Text>
            </Text>
            <CharacterPicker roster={roster} value={e.featured ? [e.featured] : []} onChange={(list) => onChange({ featured: list[0] || '', featuredAuto: true, featuredNote: '' })} max={1} disabled={!roster.length} gameName={e.gameName} onRosterChanged={() => studioCall<StudioRosterEntry[]>('roster', e.gameId, e.gameName).then(setRoster).catch(() => undefined)} />
          </div>
          <ColorInput
            size="xs"
            w={170}
            label="Schedule colour"
            description={e.color ? 'Yours' : 'From the logo'}
            format="hex"
            value={e.color || color}
            onChange={(v) => /^#[0-9a-f]{6}$/i.test(v) && v.toLowerCase() !== (e.color || color).toLowerCase() && onChange({ color: v.toLowerCase() })}
            rightSection={
              e.color ? (
                <Tooltip label="Back to the logo's colour">
                  <ActionIcon size="xs" variant="subtle" onClick={() => onChange({ color: '' })}>
                    <IconRefresh size={12} />
                  </ActionIcon>
                </Tooltip>
              ) : undefined
            }
          />
        </Group>
      )}
      {full && e.featured && art && <ArtAdjust e={e} art={art} artStyle={artStyle} onChange={onChange} />}
    </div>
  );
}

/* ───────────── featured art: move and zoom ───────────── */

/** Box shapes the schedule draws the art in, for the previews. */
const ART_PREVIEWS = [
  { label: 'Top 8 block', w: 300, h: 64 },
  { label: 'Game card', w: 180, h: 220 },
  { label: 'Vertical day', w: 200, h: 154 },
];

function ArtAdjust({ e, art, artStyle, onChange }: { e: UpcomingEvent; art: UpcomingArt; artStyle: 'bw' | 'color' | 'mixed'; onChange: (p: Partial<UpcomingEvent>) => void }) {
  const base = (artStyle === 'color' ? art.color : art.bw) || art.color || art.bw;
  const shown = withAdjust(base, e);
  const changed = (e.artZoom ?? 1) !== 1 || !!e.artDx || !!e.artDy;
  return (
    <div style={{ marginTop: 8, padding: 8, borderRadius: 6, background: 'rgba(0,0,0,0.18)' }}>
      <Group justify="space-between" mb={6}>
        <Text size="xs" fw={600}>
          Art on the schedule <Text span size="xs" c="dimmed">(this graphic only — the face itself is set in Graphics › Crops › Face mode)</Text>
        </Text>
        {changed && (
          <Button size="compact-xs" variant="subtle" onClick={() => onChange({ artZoom: 1, artDx: 0, artDy: 0 })}>
            Reset
          </Button>
        )}
      </Group>
      <Group gap={10} align="flex-start" wrap="nowrap">
        <Group gap={8} wrap="nowrap" align="flex-end">
          {ART_PREVIEWS.map((p) => (
            <div key={p.label}>
              <div
                style={{ borderRadius: 4, overflow: 'hidden', background: '#2c2c40' }}
                dangerouslySetInnerHTML={{
                  __html: `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${p.w} ${p.h}" width="${Math.round(p.w * 0.5)}" height="${Math.round(p.h * 0.5)}" style="display:block">${framedArt(shown, 0, 0, p.w, p.h, 'upcoming', undefined, { clamp: true })}</svg>`,
                }}
              />
              <Text size="10px" c="dimmed" mt={2}>
                {p.label}
              </Text>
            </div>
          ))}
        </Group>
        <Stack gap={2} style={{ flex: 1, minWidth: 140 }}>
          <Text size="xs" c="dimmed">
            Zoom
          </Text>
          <Slider size="xs" min={0.6} max={2.5} step={0.05} value={e.artZoom ?? 1} onChange={(v) => onChange({ artZoom: v })} label={(v) => `${Math.round(v * 100)}%`} />
          <Text size="xs" c="dimmed">
            Left / right
          </Text>
          <Slider size="xs" min={-0.5} max={0.5} step={0.01} value={e.artDx ?? 0} onChange={(v) => onChange({ artDx: v })} label={(v) => `${Math.round(v * 100)}`} />
          <Text size="xs" c="dimmed">
            Up / down
          </Text>
          <Slider size="xs" min={-0.5} max={0.5} step={0.01} value={e.artDy ?? 0} onChange={(v) => onChange({ artDy: v })} label={(v) => `${Math.round(v * 100)}`} />
        </Stack>
      </Group>
    </div>
  );
}

/* ───────────── event info ───────────── */

function InfoTab({
  state,
  images,
  patch,
  onPickLogo,
  onPickBackground,
  bgUrl,
  palette,
}: {
  state: UpcomingState;
  images: Record<string, string>;
  patch: (p: Partial<UpcomingState>) => void;
  onPickLogo: () => void;
  onPickBackground: () => void;
  bgUrl: string;
  palette: BgPalette | null;
}) {
  const reg = state.registration;
  // A logo from a link (e.g. liquipedia.net/commons/images/…png): downloaded into Assets\tournament logos and used here.
  const [link, setLink] = useState('');
  const [getting, setGetting] = useState(false);
  const fromLink = async () => {
    setGetting(true);
    try {
      const saved = await window.afgc.invoke<{ name: string; path: string }>('studio:importLogo', state.name || state.title, 'url', link);
      patch({ logo: saved.path });
      setLink('');
      notifyOk(`Saved as tournament logos\\${saved.name}, so every event of this series finds it.`, 'Logo added');
    } catch (e) {
      notifyError(new Error(cleanError(e)), 'Could not get the logo');
    } finally {
      setGetting(false);
    }
  };
  const setReg = (p: Partial<UpcomingState['registration']>) => patch({ registration: { ...reg, ...p } });
  const matched = !!(state.matchBackground && state.background && palette);
  return (
    <Stack gap={10}>
      <Panel title="Background">
        <Group align="center" gap="sm" wrap="nowrap">
          <div style={{ width: 160, height: 90, borderRadius: 6, flexShrink: 0, background: bgUrl ? `#000 center / cover no-repeat url("${bgUrl}")` : '#000d2f', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {!bgUrl && (
              <Text size="xs" c="dimmed">
                AFGC navy
              </Text>
            )}
          </div>
          <Stack gap={6} style={{ flex: 1 }}>
            <Group gap={6}>
              <Button size="xs" variant="default" onClick={onPickBackground}>
                {state.background ? 'Change picture…' : 'Background picture…'}
              </Button>
              {state.background && (
                <Button size="xs" variant="subtle" color="gray" onClick={() => patch({ background: '', matchBackground: false })}>
                  Remove
                </Button>
              )}
            </Group>
            {state.background && (
              <>
                <Switch size="xs" label="Colours from the picture" checked={!!state.matchBackground} onChange={(e) => patch({ matchBackground: e.currentTarget.checked })} />
                {matched && palette && (
                  <Group gap={4}>
                    {[palette.base, palette.accent, palette.accent2].filter(Boolean).map((col, i) => (
                      <Tooltip key={`${col}${i}`} label={['Ground', 'Accent', 'Second colour'][i]}>
                        <div style={{ width: 16, height: 16, borderRadius: 3, background: col, border: '1px solid rgba(255,255,255,0.25)' }} />
                      </Tooltip>
                    ))}
                    {!palette.accent && (
                      <Text size="xs" c="dimmed">
                        No strong colour in the picture — the gold becomes grey.
                      </Text>
                    )}
                  </Group>
                )}
                <div style={{ maxWidth: 220 }}>
                  <Text size="xs" c="dimmed">
                    Picture strength
                  </Text>
                  <Slider size="xs" min={0.1} max={1} step={0.05} value={state.backgroundOpacity ?? 0.9} onChange={(v) => patch({ backgroundOpacity: v })} label={(v) => `${Math.round(v * 100)}%`} />
                </div>
              </>
            )}
          </Stack>
        </Group>
      </Panel>
      <Panel title="Header">
        <Group align="flex-end" gap="sm" wrap="nowrap" mb={8}>
          <div style={{ width: 160, height: 70, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000d2f', borderRadius: 6, flexShrink: 0 }}>
            {state.logo && images[state.logo] ? (
              <img src={images[state.logo]} alt="" style={{ maxWidth: 150, maxHeight: 62 }} />
            ) : (
              <Text size="xs" c="dimmed">
                No event logo
              </Text>
            )}
          </div>
          <Stack gap={4}>
            <Group gap={6} wrap="nowrap">
              <Button size="xs" variant="default" onClick={onPickLogo}>
                Choose event logo…
              </Button>
              <TextInput
                size="xs"
                w={300}
                placeholder="or paste a logo link (the organizer's site)"
                value={link}
                onChange={(e) => setLink(e.currentTarget.value)}
                onKeyDown={(e) => e.key === 'Enter' && link.trim() && void fromLink()}
              />
              <Button size="xs" variant="light" loading={getting} disabled={!link.trim()} onClick={() => void fromLink()}>
                Get
              </Button>
            </Group>
            <Text size="xs" c="dimmed">
              Tip: put logos in Assets\event logos (named like the tournament) and they're picked up automatically.
            </Text>
          </Stack>
        </Group>
        <Group grow gap={8}>
          <TextInput size="xs" label="Title" value={state.title} onChange={(e) => patch({ title: e.currentTarget.value.toUpperCase() })} />
          <TextInput size="xs" label="Small line above the title" value={state.kicker} onChange={(e) => patch({ kicker: e.currentTarget.value.toUpperCase() })} />
        </Group>
        <Group grow gap={8} mt={8}>
          <TextInput size="xs" label="Dates" placeholder="Automatic" value={state.dates} onChange={(e) => patch({ dates: e.currentTarget.value.toUpperCase() })} />
          <TextInput size="xs" label="Place" value={state.place} onChange={(e) => patch({ place: e.currentTarget.value.toUpperCase() })} />
        </Group>
        <Group grow gap={8} mt={8}>
          <TextInput size="xs" label="Footer link" value={state.footerLink} onChange={(e) => patch({ footerLink: e.currentTarget.value })} />
          <TextInput size="xs" label="Footer right (hashtag or website)" value={state.footerRight} onChange={(e) => patch({ footerRight: e.currentTarget.value })} />
        </Group>
        <Switch mt={10} size="xs" label="Show entrant counts" checked={state.showEntrants} onChange={(e) => patch({ showEntrants: e.currentTarget.checked })} />
      </Panel>
      <Panel title="Registration">
        <Switch size="xs" label="Show registration box" checked={reg.show} onChange={(e) => setReg({ show: e.currentTarget.checked })} />
        {reg.show && (
          <Stack gap={8} mt={8}>
            <TextInput size="xs" label="Closes" placeholder="Automatic from start.gg" value={reg.closesText} onChange={(e) => setReg({ closesText: e.currentTarget.value })} />
            <TextInput
              size="xs"
              label="Line 1"
              placeholder="4-DAY COMPETITOR $140 UNTIL NOV 30, THEN $150"
              value={reg.lines[0] || ''}
              onChange={(e) => setReg({ lines: [e.currentTarget.value, reg.lines[1] || ''] })}
            />
            <TextInput
              size="xs"
              label="Line 2"
              placeholder="4-DAY SPECTATOR $110 UNTIL NOV 30, THEN $120"
              value={reg.lines[1] || ''}
              onChange={(e) => setReg({ lines: [reg.lines[0] || '', e.currentTarget.value] })}
            />
          </Stack>
        )}
      </Panel>
      <Panel title="Headings and lists">
        <TextInput size="xs" label="Heading for main games" placeholder="MAIN GAMES" value={state.mainTitle ?? ''} onChange={(e) => patch({ mainTitle: e.currentTarget.value.toUpperCase() })} />
        <TextInput size="xs" mt={8} label="Heading for side games" placeholder="SIDE GAMES" value={state.sideTitle ?? ''} onChange={(e) => patch({ sideTitle: e.currentTarget.value.toUpperCase() })} />
        <TextInput size="xs" mt={8} label="Heading for the side games that are team events (list on the right)" placeholder="TEAM EVENTS" value={state.teamTitle} onChange={(e) => patch({ teamTitle: e.currentTarget.value.toUpperCase() })} />
        <TextInput size="xs" mt={8} label="Heading for the other side games (list on the right)" placeholder="SIDE GAMES" value={state.communityTitle} onChange={(e) => patch({ communityTitle: e.currentTarget.value.toUpperCase() })} />
        <Textarea
          size="xs"
          mt={8}
          autosize
          minRows={2}
          label="More side games (comma separated, for ones not on start.gg yet)"
          value={state.communityExtra}
          onChange={(e) => patch({ communityExtra: e.currentTarget.value })}
        />
        <TextInput size="xs" mt={8} label="Note under the side games list" placeholder="TOP 4 ON STREAM · MORE TBA" value={state.communityNote} onChange={(e) => patch({ communityNote: e.currentTarget.value })} />
      </Panel>
    </Stack>
  );
}

/* ───────────── stream schedule ───────────── */

function ScheduleTab({ state, patch }: { state: UpcomingState; patch: (p: Partial<UpcomingState>) => void }) {
  const days = localDays(state.timezone || 'UTC', state.startAt, state.endAt);
  const dayOptions = days.map((d) => {
    const [, m, dd] = d.split('-').map(Number);
    return { value: d, label: `${weekdayShort(d)} ${['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'][m - 1]} ${dd}` };
  });
  const eventOptions = [
    ...state.events
      .filter((e) => e.role !== 'hidden' && e.scope !== 'other')
      .sort((a, b) => a.order - b.order)
      .map((e) => ({ value: e.key, label: e.short || e.label })),
    { value: '__custom', label: 'Other (type a title)' },
  ];
  const channelOptions = state.channels.map((c) => ({ value: c.key, label: c.label || c.key }));
  const ref = (state.startAt || Date.now() / 1000) * 1000;
  const venueOffset = offsetMinutes(state.timezone || 'UTC', ref);

  const setRow = (id: string, p: Partial<UpcomingStream>) => patch({ schedule: state.schedule.map((r) => (r.id === id ? { ...r, ...p } : r)) });
  const dayLabel = (d: string) => dayOptions.find((o) => o.value === d)?.label || d;

  // Day tabs: days that have blocks, plus days you've added but not filled yet.
  const [addedDays, setAddedDays] = useState<string[]>([]);
  const tabDays = [...new Set([...state.schedule.map((r) => r.day).filter(Boolean), ...addedDays])].sort();
  const [day, setDay] = useState<string>(tabDays[0] || '');
  const current = tabDays.includes(day) ? day : tabDays[0] || '';
  const freeDays = days.filter((d) => !tabDays.includes(d));
  const [confirmRemove, setConfirmRemove] = useState(false);
  const dayRows = state.schedule.filter((r) => r.day === current);

  const addDay = (d: string) => {
    setAddedDays((x) => [...new Set([...x, d])]);
    setDay(d);
    setConfirmRemove(false);
  };
  const removeDay = () => {
    patch({ schedule: state.schedule.filter((r) => r.day !== current) });
    setAddedDays((x) => x.filter((d) => d !== current));
    setDay('');
    setConfirmRemove(false);
  };
  const addRow = () => {
    if (!current) return;
    const last = dayRows[dayRows.length - 1];
    patch({
      schedule: [
        ...state.schedule,
        { id: newId(), day: current, start: last?.end || '', end: '', eventKey: '', title: '', phase: '', channel: last?.channel || state.channels[0]?.key || '' },
      ],
    });
  };
  const setChannel = (i: number, p: Partial<UpcomingChannel>) => patch({ channels: state.channels.map((c, k) => (k === i ? { ...c, ...p } : c)) });

  return (
    <Stack gap={10}>
      <Panel title="Time zones">
        <Text size="xs" c="dimmed" mb={8}>
          Type every time in the venue's own time ({state.city || 'local'}). These columns are added; ones on the same clock as the venue are left out.
        </Text>
        <Chip.Group multiple value={state.zones} onChange={(v) => patch({ zones: v })}>
          <Group gap={6}>
            {ZONE_CHOICES.map((z) => {
              const same = offsetMinutes(z.zone, ref) === venueOffset;
              return (
                <Chip key={z.zone} value={z.zone} size="xs" disabled={same}>
                  {z.label} ({z.abbr(ref)}){same ? ' = venue' : ''}
                </Chip>
              );
            })}
          </Group>
        </Chip.Group>
      </Panel>
      <Panel title="Streams" actions={<Button size="compact-xs" variant="light" leftSection={<IconPlus size={13} />} onClick={() => patch({ channels: [...state.channels, { key: newId(), label: 'NEW', url: 'twitch.tv/' }] })}>Add stream</Button>}>
        {state.channels.length === 0 && (
          <Text size="xs" c="dimmed">
            start.gg lists no streams for this event yet. Add them here.
          </Text>
        )}
        <Stack gap={6}>
          {state.channels.map((c, i) => (
            <Group key={c.key} gap={6} wrap="nowrap">
              <TextInput size="xs" w={110} label={i === 0 ? 'Chip' : undefined} value={c.label} onChange={(e) => setChannel(i, { label: e.currentTarget.value.toUpperCase() })} />
              <TextInput size="xs" style={{ flex: 1 }} label={i === 0 ? 'Link shown on the graphic' : undefined} value={c.url} onChange={(e) => setChannel(i, { url: e.currentTarget.value })} />
              <ActionIcon
                variant="subtle"
                color="red"
                mt={i === 0 ? 22 : 0}
                aria-label="Remove stream"
                onClick={() => patch({ channels: state.channels.filter((_, k) => k !== i), schedule: state.schedule.map((r) => (r.channel === c.key ? { ...r, channel: '' } : r)) })}
              >
                <IconTrash size={15} />
              </ActionIcon>
            </Group>
          ))}
        </Stack>
      </Panel>
      <Panel
        title="Schedule"
        actions={
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <Button size="compact-xs" variant="light" leftSection={<IconPlus size={13} />} disabled={!freeDays.length}>
                Add day
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {freeDays.map((d) => (
                <Menu.Item key={d} onClick={() => addDay(d)}>
                  {dayLabel(d)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        }
      >
        <Text size="xs" c="dimmed" mb={8}>
          Add a day, then one line per stream block on it (e.g. GBVSR Top 8, 10:00–13:00 on TV). For big events, the Top 8s are enough. Times like 6pm, 1800 or 18:00 all work.
        </Text>
        {tabDays.length === 0 && (
          <Text size="sm" c="dimmed" my={10}>
            No days yet — click <b>Add day</b> to start.
          </Text>
        )}
        {tabDays.length > 0 && (
          <Group gap={6} mb={10}>
            {tabDays.map((d) => {
              const n = state.schedule.filter((r) => r.day === d).length;
              return (
                <Button
                  key={d}
                  size="compact-sm"
                  variant={d === current ? 'filled' : 'default'}
                  onClick={() => {
                    setDay(d);
                    setConfirmRemove(false);
                  }}
                >
                  {dayLabel(d)}
                  {n ? ` · ${n}` : ''}
                </Button>
              );
            })}
          </Group>
        )}
        <Stack gap={6}>
          {dayRows.map((r) => {
            const problem = rowProblem(r, days);
            return (
            <div key={r.id}>
            <Group gap={6} wrap="nowrap">
              <TextInput size="xs" w={64} placeholder="18:00" value={r.start} onChange={(e) => setRow(r.id, { start: e.currentTarget.value })} onBlur={(e) => setRow(r.id, { start: normTime(e.currentTarget.value) })} />
              <TextInput size="xs" w={64} placeholder="21:00" value={r.end} onChange={(e) => setRow(r.id, { end: e.currentTarget.value })} onBlur={(e) => setRow(r.id, { end: normTime(e.currentTarget.value) })} />
              <Select
                size="xs"
                w={150}
                searchable
                data={eventOptions}
                value={r.eventKey || '__custom'}
                allowDeselect={false}
                onChange={(v) => setRow(r.id, { eventKey: !v || v === '__custom' ? '' : v })}
              />
              {!r.eventKey && <TextInput size="xs" w={110} placeholder="Title" value={r.title} onChange={(e) => setRow(r.id, { title: e.currentTarget.value.toUpperCase() })} />}
              <Autocomplete size="xs" style={{ flex: 1, minWidth: 90 }} placeholder="TOP 8" data={PHASES} value={r.phase} onChange={(v) => setRow(r.id, { phase: v.toUpperCase() })} />
              <Select size="xs" w={100} data={channelOptions} value={r.channel || null} placeholder="Stream" onChange={(v) => setRow(r.id, { channel: v || '' })} />
              <ActionIcon variant="subtle" color="red" aria-label="Remove block" onClick={() => patch({ schedule: state.schedule.filter((x) => x.id !== r.id) })}>
                <IconTrash size={15} />
              </ActionIcon>
            </Group>
            {problem && (
              <Text size="xs" c="yellow" mt={2} ml={4}>
                ⚠ {problem}
              </Text>
            )}
            </div>
            );
          })}
        </Stack>
        {current && (
          <Group mt={8} gap={8} justify="space-between">
            <Button size="compact-xs" variant="light" leftSection={<IconPlus size={13} />} onClick={addRow}>
              Add block to {dayLabel(current)}
            </Button>
            <Button size="compact-xs" variant="subtle" color="red" leftSection={<IconTrash size={13} />} onClick={() => (confirmRemove || !dayRows.length ? removeDay() : setConfirmRemove(true))}>
              {confirmRemove ? `Click again to remove ${dayLabel(current)} and its ${dayRows.length} block${dayRows.length === 1 ? '' : 's'}` : `Remove ${dayLabel(current)}`}
            </Button>
          </Group>
        )}
        <Group mt={12} gap={10} align="center">
          <Text size="xs" fw={600}>
            Look on the graphic
          </Text>
          <Select
            size="xs"
            w={290}
            allowDeselect={false}
            value={(state.scheduleStyle as string) === 'table' ? 'timeline' : state.scheduleStyle ?? 'timeline'}
            onChange={(v) => v && patch({ scheduleStyle: v as UpcomingScheduleStyle })}
            data={[
              { value: 'timeline', label: 'Timeline — a lane per stream' },
              { value: 'grid', label: 'Game grid — a column per game' },
              { value: 'cards', label: 'Game cards — a card per game' },
              { value: 'vertical', label: 'Vertical days — 1080×1350 per day' },
              { value: 'list', label: 'Table — a line per block' },
            ]}
          />
          {['timeline', 'list'].includes(((state.scheduleStyle as string) === 'table' ? 'timeline' : state.scheduleStyle) ?? 'timeline') && (
            <Select
              size="xs"
              w={250}
              allowDeselect={false}
              value={state.schedulePlace ?? 'auto'}
              onChange={(v) => v && patch({ schedulePlace: v as 'auto' | 'beside' | 'page' })}
              data={[
                { value: 'auto', label: 'Schedule: beside the games if it fits' },
                { value: 'beside', label: 'Schedule: beside the games' },
                { value: 'page', label: 'Schedule: on its own image' },
              ]}
            />
          )}
          {(state.scheduleStyle ?? 'timeline') !== 'list' && (
            <Switch
              size="xs"
              label="Featured character art"
              checked={state.scheduleArt !== false}
              onChange={(e) => patch({ scheduleArt: e.currentTarget.checked })}
            />
          )}
          {(state.scheduleStyle ?? 'timeline') !== 'list' && state.scheduleArt !== false && (
            <Select
              size="xs"
              w={250}
              allowDeselect={false}
              value={state.artStyle ?? 'bw'}
              onChange={(v) => v && patch({ artStyle: v as 'bw' | 'color' | 'mixed' })}
              data={[
                { value: 'bw', label: 'Art in black and white' },
                { value: 'mixed', label: 'Black and white, Top 8 in colour' },
                { value: 'color', label: 'Art in colour' },
              ]}
            />
          )}
          {(state.scheduleStyle ?? 'timeline') === 'timeline' && (
            <Group gap={6} align="center">
              <Text size="xs" fw={600}>
                Tell games apart by
              </Text>
              <SegmentedControl
                size="xs"
                value={state.blockMark === 'none' || state.blockMark === 'fill' ? state.blockMark : 'color'}
                onChange={(v) => patch({ blockMark: v as 'color' | 'fill' | 'none' })}
                data={[
                  { value: 'color', label: 'Colour bar' },
                  { value: 'fill', label: 'Filled in colour' },
                  { value: 'none', label: 'Nothing' },
                ]}
              />
            </Group>
          )}
          {(state.scheduleStyle ?? 'timeline') === 'timeline' && (
            <Switch
              size="xs"
              label="Stretch short days across the panel"
              checked={state.timelineFill === 'stretch'}
              onChange={(e) => patch({ timelineFill: e.currentTarget.checked ? 'stretch' : 'hours' })}
            />
          )}
        </Group>
        <TextInput size="xs" mt={10} label="Note beside the schedule heading" value={state.scheduleNote} onChange={(e) => patch({ scheduleNote: e.currentTarget.value.toUpperCase() })} />
      </Panel>
    </Stack>
  );
}
