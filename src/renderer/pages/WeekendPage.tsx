// src/renderer/pages/WeekendPage.tsx
//
// This Weekend: several tournaments on one graphic. Paste each start.gg link;
// each one loads exactly like an Upcoming Event (games, logos, dates, streams,
// and any changes you made to it there). Big events go in the featured cards,
// smaller ones in "Also this weekend".
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Alert, Autocomplete, Badge, Button, Collapse, Group, Loader, SegmentedControl, Slider, Stack, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconArrowDown, IconArrowUp, IconClipboard, IconFolder, IconPencil, IconPlus, IconRefresh, IconTrash, IconUsers, IconUsersMinus } from '@tabler/icons-react';
import type { UpcomingRecent, UpcomingState, UpcomingStatics, WeekendSettings } from '../../shared/upcoming';

type WeekendItemCfg = WeekendSettings['items'][number];
import type { StudioArt } from '../../shared/studio';
import { cleanError } from '../lib/api';
import { notifyError, notifyOk } from '../lib/app-context';
import { useDebounced } from '../lib/hooks';
import { Panel } from '../components/ui';
import { buildWeekend } from '../upcoming/build';
import SaveButton from '../studio/SaveButton';
import { affinityFonts } from '../studio/affinityfonts';
import { studioCall } from '../studio/GraphicStudio';
import { backgroundPalette, type BgPalette } from '../studio/palette';
import { renderPng } from './UpcomingPage';

function call<T>(method: string, ...args: unknown[]): Promise<T> {
  return window.afgc.invoke<T>(`upcoming:${method}`, ...args).catch((e: unknown) => {
    throw new Error(cleanError(e));
  });
}

const DEFAULTS: WeekendSettings = {
  title: 'THIS WEEKEND',
  kicker: 'UPCOMING EVENTS',
  minorTitle: 'ALSO THIS WEEKEND',
  footerLink: '',
  footerRight: '#AFGC',
  items: [],
  matchBackground: true,
  backgroundOpacity: 0.9,
};

/** Tournaments this size or bigger start as featured cards (you can switch any of them). */
const FEATURED_FROM = 100;
/** The tournament's own hashtag (its Upcoming Event's bottom right, from start.gg), unless it's the weekend's own. */
const autoHashtag = (s: UpcomingState | undefined, weekend: string) => {
  const h = (s?.footerRight || '').trim();
  return h.startsWith('#') && h.toLowerCase() !== (weekend || '').trim().toLowerCase() && h.toLowerCase() !== '#afgc' ? h : '';
};
const tourNames = (s: UpcomingState | undefined) => [...new Set((s?.events || []).filter((e) => (e.role === 'main' || e.role === 'side') && e.tour).map((e) => e.tourText || (e.tour === 'awt' ? 'ARC WORLD TOUR' : e.tour === 'gbvs' ? 'GBVS WORLD TOUR' : 'TOUR EVENT')))];
const entrantsOf = (s: UpcomingState) => s.events.filter((e) => e.role === 'main' || e.role === 'side').reduce((n, e) => n + (e.entrants || 0), 0);

export default function WeekendPage() {
  const [cfg, setCfg] = useState<WeekendSettings | null>(null);
  const [states, setStates] = useState<Record<string, UpcomingState>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const [input, setInput] = useState('');
  const [adding, setAdding] = useState(false);
  const [recent, setRecent] = useState<UpcomingRecent[]>([]);
  const [statics, setStatics] = useState<UpcomingStatics | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const [bgUrl, setBgUrl] = useState('');
  const [bgPalette, setBgPalette] = useState<BgPalette | null>(null);
  const [busy, setBusy] = useState(false);
  const [lastFolder, setLastFolder] = useState('');
  const [editing, setEditing] = useState('');
  const [flags, setFlags] = useState<Record<string, string>>({});
  const [gameList, setGameList] = useState<string[]>([]);
  const loaded = useRef(false);

  // Your saved weekend, the recent tournaments and the pictures every graphic uses.
  useEffect(() => {
    call<WeekendSettings | null>('weekendGet')
      .then((s) => setCfg({ ...DEFAULTS, ...(s || {}) }))
      .catch(() => setCfg({ ...DEFAULTS }));
    call<UpcomingRecent[]>('recent').then(setRecent).catch(() => undefined);
    call<UpcomingStatics>('statics', '').then(setStatics).catch((e) => notifyError(e));
    call<Array<{ name: string }>>('gameList')
      .then((l) => setGameList([...new Set(l.map((g) => g.name))]))
      .catch(() => undefined);
  }, []);

  // Autosave.
  const toSave = useDebounced(cfg, 600);
  useEffect(() => {
    if (!toSave) return;
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    call('weekendSave', toSave).catch(() => undefined);
  }, [toSave]);

  // Each tournament as you saved it for its Upcoming Event graphic (or fresh from start.gg the first time).
  const slugKey = cfg?.items.map((i) => i.slug).join('|') || '';
  useEffect(() => {
    if (!cfg) return;
    for (const it of cfg.items) if (!states[it.slug] && !loading[it.slug]) void fetchOne(it.slug);
  }, [slugKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchOne = async (slug: string, refresh = false) => {
    setLoading((m) => ({ ...m, [slug]: true }));
    try {
      const s = await call<UpcomingState>('load', slug, { refresh });
      setStates((m) => ({ ...m, [s.slug]: s }));
      // Saved like any Upcoming Event, so it opens there with the same games and logos.
      await call('save', s).catch(() => undefined);
      return s;
    } catch (e) {
      notifyError(e, `Couldn’t load ${slug}`);
      return null;
    } finally {
      setLoading((m) => ({ ...m, [slug]: false }));
    }
  };

  const add = async (target: string) => {
    if (!cfg || !target.trim()) return;
    setAdding(true);
    try {
      const s = await fetchOne(target.trim());
      if (!s) return;
      if (cfg.items.some((i) => i.slug === s.slug)) {
        notifyOk(`${s.title || s.name} is already on the graphic.`, 'Already added');
        return;
      }
      const tier: 'featured' | 'minor' = entrantsOf(s) >= FEATURED_FROM ? 'featured' : 'minor';
      setCfg((c) => (c ? { ...c, items: [...c.items, { slug: s.slug, tier }] } : c));
      setInput('');
    } finally {
      setAdding(false);
    }
  };

  const patch = (p: Partial<WeekendSettings>) => setCfg((c) => (c ? { ...c, ...p } : c));
  const setTier = (slug: string, tier: 'featured' | 'minor') => setCfg((c) => (c ? { ...c, items: c.items.map((i) => (i.slug === slug ? { ...i, tier } : i)) } : c));
  const remove = (slug: string) => setCfg((c) => (c ? { ...c, items: c.items.filter((i) => i.slug !== slug) } : c));
  const move = (slug: string, d: -1 | 1) =>
    setCfg((c) => {
      if (!c) return c;
      const list = [...c.items];
      const i = list.findIndex((x) => x.slug === slug);
      const j = i + d;
      if (i < 0 || j < 0 || j >= list.length) return c;
      [list[i], list[j]] = [list[j], list[i]];
      return { ...c, items: list };
    });

  // Logos (tournaments and games).
  const logoKey = Object.values(states)
    .flatMap((s) => [s.logo, ...s.events.map((e) => e.logo)])
    .join('|');
  useEffect(() => {
    const need = [...new Set(Object.values(states).flatMap((s) => [s.logo, ...s.events.map((e) => e.logo)]))].filter((p) => p && !(p in images));
    if (!need.length) return;
    call<Record<string, string>>('assets', need)
      .then((got) => setImages((m) => ({ ...m, ...got })))
      .catch(() => undefined);
  }, [logoKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each venue's flag (by country code).
  const ccKey = [...new Set(Object.values(states).map((s) => (s.online ? '' : s.countryCode)).filter(Boolean))].join('|');
  useEffect(() => {
    for (const cc of ccKey.split('|').filter((c) => c && !(c in flags)))
      call<UpcomingStatics>('statics', cc)
        .then((x) => setFlags((m) => ({ ...m, [cc]: x.venueFlag || '' })))
        .catch(() => undefined);
  }, [ccKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // A tournament's own changes (its logo): kept in its Upcoming Event too.
  const patchState = (slug: string, p: Partial<UpcomingState>) => {
    const s = states[slug];
    if (!s) return;
    const next = { ...s, ...p };
    setStates((m) => ({ ...m, [slug]: next }));
    call('save', next).catch(() => undefined);
  };
  const patchItem = (slug: string, p: Partial<WeekendItemCfg>) => setCfg((c) => (c ? { ...c, items: c.items.map((i) => (i.slug === slug ? { ...i, ...p } : i)) } : c));

  // Background picture and its colours.
  useEffect(() => {
    let live = true;
    const file = cfg?.background || '';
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
  }, [cfg?.background]);
  const pickBackground = async () => {
    try {
      const file = await studioCall<string | null>('pickImage');
      if (file) patch({ background: file, matchBackground: true, backgroundOpacity: Math.max(cfg?.backgroundOpacity ?? 0.9, 0.9) });
    } catch (e) {
      notifyError(e);
    }
  };

  const items = useMemo(
    () =>
      cfg
        ? cfg.items
            .filter((i) => states[i.slug])
            .map((i) => {
              const st = states[i.slug];
              return {
                state: i.hideEntrants ? { ...st, showEntrants: false } : st,
                tier: i.tier,
                hashtag: i.hashtag ?? autoHashtag(st, cfg.footerRight),
                flag: st.online ? '' : flags[st.countryCode] || '',
                hideTour: !!i.hideTour,
              };
            })
        : [],
    [cfg, states, flags]
  );
  const toggleEntrants = (slug: string) => setCfg((c) => (c ? { ...c, items: c.items.map((i) => (i.slug === slug ? { ...i, hideEntrants: !i.hideEntrants } : i)) } : c));
  const input0 = (embedFonts: boolean) =>
    cfg && statics
      ? {
          title: cfg.title,
          kicker: cfg.kicker,
          minorTitle: cfg.minorTitle,
          footerLink: cfg.footerLink,
          footerRight: cfg.footerRight,
          items,
          statics,
          images,
          embedFonts,
          background: bgUrl,
          backgroundOpacity: cfg.backgroundOpacity,
          matchBackground: cfg.matchBackground,
          palette: bgPalette,
        }
      : null;
  // One object per change (not per render), so the debounce settles.
  const previewDeps = useMemo(() => ({ cfg, items, images, bgUrl, bgPalette, statics }), [cfg, items, images, bgUrl, bgPalette, statics]);
  const previewKey = useDebounced(previewDeps, 250);
  const built = useMemo(() => {
    const inp = input0(true);
    if (!inp) return null;
    try {
      return buildWeekend(inp);
    } catch (err) {
      return { pages: [], layout: 'feature' as const, warnings: [`The preview couldn't be drawn: ${(err as Error)?.message || err}.`] };
    }
  }, [previewKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [url, setUrl] = useState('');
  useEffect(() => {
    const svg = built?.pages[0]?.svg;
    if (!svg) {
      setUrl('');
      return;
    }
    const u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [built]);

  const exportAll = async (withSvg = false) => {
    const a = input0(true);
    const b = withSvg ? input0(false) : null;
    if (!a || (withSvg && !b) || !cfg) return;
    setBusy(true);
    try {
      const withFonts = buildWeekend(a);
      const plain = b ? buildWeekend(b) : null;
      const pages = [];
      for (let i = 0; i < withFonts.pages.length; i++) {
        const pg = withFonts.pages[i];
        pages.push({ name: pg.name, png: await renderPng(pg.svg, pg.width, pg.height), svg: plain ? affinityFonts(plain.pages[i].svg) : '' });
      }
      const first = items.map((i) => i.state).sort((x, y) => (x.startAt || 0) - (y.startAt || 0))[0];
      const res = await call<{ folder: string; files: string[] }>('export', cfg.title || 'This Weekend', pages, first?.startAt ?? null, first?.timezone ?? null);
      setLastFolder(res.folder);
      notifyOk(withSvg ? 'Saved the PNG and the SVG for Affinity.' : 'Saved the PNG.', 'Graphic saved');
    } catch (e) {
      notifyError(e, 'Couldn’t save the graphic');
    } finally {
      setBusy(false);
    }
  };

  if (!cfg) return <Loader size="sm" />;
  const onGraphic = new Set(cfg.items.map((i) => i.slug));
  const quick = recent.filter((r) => !onGraphic.has(r.slug)).slice(0, 8);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.25fr)', gap: 16, alignItems: 'start' }}>
      <Stack gap={10} className="split-col">
        <Panel title="Tournaments">
          <Group gap={6} wrap="nowrap" align="flex-end">
            <TextInput
              size="xs"
              style={{ flex: 1 }}
              label="start.gg link"
              placeholder="start.gg/tournament/…"
              value={input}
              onChange={(e) => setInput(e.currentTarget.value)}
              onKeyDown={(e) => e.key === 'Enter' && void add(input)}
            />
            <Button size="xs" leftSection={<IconPlus size={14} />} loading={adding} onClick={() => void add(input)}>
              Add
            </Button>
          </Group>
          {quick.length > 0 && (
            <Group gap={4} mt={6}>
              <Text size="xs" c="dimmed">
                Recent:
              </Text>
              {quick.map((r) => (
                <Badge key={r.slug} variant="default" style={{ cursor: 'pointer', textTransform: 'none' }} onClick={() => void add(r.slug)}>
                  + {r.title}
                </Badge>
              ))}
            </Group>
          )}
          <Stack gap={6} mt={10}>
            {cfg.items.length === 0 && (
              <Text size="xs" c="dimmed">
                Add each tournament happening this weekend. Ones with {FEATURED_FROM}+ entrants start as featured cards; the rest go under “{cfg.minorTitle || 'Also this weekend'}”.
              </Text>
            )}
            {cfg.items.map((it, i) => {
              const s = states[it.slug];
              const n = s ? entrantsOf(s) : 0;
              const games = s ? s.events.filter((e) => e.role === 'main' || e.role === 'side').length : 0;
              return (
                <div key={it.slug} style={{ border: '1px solid var(--afgc-line-soft)', borderRadius: 6 }}>
                <Group gap={8} wrap="nowrap" style={{ padding: '6px 10px' }}>
                  {s?.logo && images[s.logo] ? (
                    <img src={images[s.logo]} alt="" style={{ width: 44, height: 30, objectFit: 'contain' }} />
                  ) : (
                    <div style={{ width: 44 }} />
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" fw={600} truncate>
                      {s ? s.title || s.name : it.slug} {loading[it.slug] && <Loader size={10} />}
                    </Text>
                    <Text size="xs" c="dimmed" truncate>
                      {s ? [s.dates, s.online ? 'Online' : s.place, `${games} game${games === 1 ? '' : 's'}`, n ? `${n} entrants` : ''].filter(Boolean).join(' · ') : 'Loading…'}
                    </Text>
                  </div>
                  <SegmentedControl
                    size="xs"
                    value={it.tier}
                    onChange={(v) => setTier(it.slug, v as 'featured' | 'minor')}
                    data={[
                      { value: 'featured', label: 'Featured' },
                      { value: 'minor', label: 'Smaller' },
                    ]}
                  />
                  <Tooltip label={it.hideEntrants ? 'Entrant count is hidden on this card — click to show it' : 'Hide the entrant count on this card'}>
                    <ActionIcon size="sm" variant={it.hideEntrants ? 'light' : 'subtle'} color={it.hideEntrants ? 'red' : 'gray'} onClick={() => toggleEntrants(it.slug)}>
                      {it.hideEntrants ? <IconUsersMinus size={14} /> : <IconUsers size={14} />}
                    </ActionIcon>
                  </Tooltip>
                  <Tooltip label="Logo, hashtag and tour for this card">
                    <ActionIcon size="sm" variant={editing === it.slug ? 'light' : 'subtle'} onClick={() => setEditing((e) => (e === it.slug ? '' : it.slug))}>
                      <IconPencil size={14} />
                    </ActionIcon>
                  </Tooltip>
                  <Group gap={0} wrap="nowrap">
                    <ActionIcon size="sm" variant="subtle" disabled={i === 0} onClick={() => move(it.slug, -1)}>
                      <IconArrowUp size={14} />
                    </ActionIcon>
                    <ActionIcon size="sm" variant="subtle" disabled={i === cfg.items.length - 1} onClick={() => move(it.slug, 1)}>
                      <IconArrowDown size={14} />
                    </ActionIcon>
                    <Tooltip label="Get the latest from start.gg (keeps your changes)">
                      <ActionIcon size="sm" variant="subtle" onClick={() => void fetchOne(it.slug, true)}>
                        <IconRefresh size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label="Take off this graphic">
                      <ActionIcon size="sm" variant="subtle" color="red" onClick={() => remove(it.slug)}>
                        <IconTrash size={14} />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                </Group>
                {s && (
                  <Collapse in={editing === it.slug}>
                    <ItemEditor
                      item={it}
                      state={s}
                      logoUrl={s.logo ? images[s.logo] : ''}
                      autoTag={autoHashtag(s, cfg.footerRight)}
                      onLogo={(logo) => patchState(it.slug, { logo })}
                      onEvents={(events) => patchState(it.slug, { events, schedule: s.schedule.filter((r) => !r.eventKey || events.some((e) => e.key === r.eventKey)) })}
                      gameList={gameList}
                      onItem={(p) => patchItem(it.slug, p)}
                      pickDir={statics?.gameLogos[0]?.path?.replace(/[\\/][^\\/]+$/, '')}
                    />
                  </Collapse>
                )}
                </div>
              );
            })}
          </Stack>
          <Text size="xs" c="dimmed" mt={8}>
            Games, game logos, streams, tours and Top 8 times come from each tournament’s Upcoming Event page — change them there and press refresh here. The pencil changes a card’s logo, hashtag and tour line.
          </Text>
        </Panel>

        <Panel title="Text">
          <Group grow gap={8}>
            <TextInput size="xs" label="Title" value={cfg.title} onChange={(e) => patch({ title: e.currentTarget.value.toUpperCase() })} />
            <TextInput size="xs" label="Above the title" value={cfg.kicker} onChange={(e) => patch({ kicker: e.currentTarget.value.toUpperCase() })} />
          </Group>
          <Group grow gap={8} mt={6}>
            <TextInput size="xs" label="Smaller tournaments heading" value={cfg.minorTitle} onChange={(e) => patch({ minorTitle: e.currentTarget.value.toUpperCase() })} />
            <TextInput size="xs" label="Bottom right" placeholder="#AFGC" value={cfg.footerRight} onChange={(e) => patch({ footerRight: e.currentTarget.value })} />
          </Group>
          <TextInput size="xs" mt={6} label="Bottom middle (optional)" placeholder="e.g. full schedules at afgc.gg" value={cfg.footerLink} onChange={(e) => patch({ footerLink: e.currentTarget.value })} />
        </Panel>

        <Panel title="Background">
          <Group gap={6}>
            <Button size="xs" variant="default" onClick={() => void pickBackground()}>
              {cfg.background ? 'Change picture…' : 'Background picture…'}
            </Button>
            {cfg.background && (
              <Button size="xs" variant="subtle" color="gray" onClick={() => patch({ background: '', matchBackground: false })}>
                Remove
              </Button>
            )}
          </Group>
          {cfg.background && (
            <Stack gap={6} mt={8}>
              <Switch size="xs" label="Colours from the picture" checked={!!cfg.matchBackground} onChange={(e) => patch({ matchBackground: e.currentTarget.checked })} />
              <div style={{ maxWidth: 220 }}>
                <Text size="xs" c="dimmed">
                  Picture strength
                </Text>
                <Slider size="xs" min={0.1} max={1} step={0.05} value={cfg.backgroundOpacity ?? 0.9} onChange={(v) => patch({ backgroundOpacity: v })} label={(v) => `${Math.round(v * 100)}%`} />
              </div>
            </Stack>
          )}
        </Panel>
      </Stack>

      <div className="split-col">
        <Panel
          title="Preview"
          actions={
            <>
              <SaveButton label="Save image" loading={busy} disabled={!built || !items.length} onSave={(svg) => void exportAll(svg)} />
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
          {url && <img src={url} alt="" style={{ width: '100%', display: 'block', borderRadius: 6, border: '1px solid var(--afgc-line-soft)' }} />}
          <Text size="xs" c="dimmed" mt={8}>
            Saves a 1920×1080 PNG and an SVG for Affinity in Exports\Events, in a folder dated to the first tournament.
          </Text>
        </Panel>
      </div>
    </div>
  );
}

/** A card's own settings: its logo (a file, the clipboard or a link), its hashtag and whether the tour line shows. */
function ItemEditor({
  item,
  state,
  logoUrl,
  autoTag,
  onLogo,
  onEvents,
  gameList,
  onItem,
  pickDir,
}: {
  item: WeekendItemCfg;
  state: UpcomingState;
  logoUrl: string;
  autoTag: string;
  onLogo: (path: string) => void;
  onEvents: (events: UpcomingState['events']) => void;
  gameList: string[];
  onItem: (p: Partial<WeekendItemCfg>) => void;
  pickDir?: string;
}) {
  const [link, setLink] = useState('');
  const [getting, setGetting] = useState<'' | 'url' | 'clipboard'>('');
  const name = state.name || state.title;
  const importLogo = async (from: 'url' | 'clipboard') => {
    setGetting(from);
    try {
      const saved = await window.afgc.invoke<{ name: string; path: string }>('studio:importLogo', name, from, from === 'url' ? link.trim() : undefined);
      onLogo(saved.path);
      setLink('');
      notifyOk(`Saved as tournament logos\\${saved.name}, so every event of this series finds it.`, 'Logo added');
    } catch (e) {
      notifyError(new Error(cleanError(e)), 'Could not get the logo');
    } finally {
      setGetting('');
    }
  };
  const pick = async () => {
    const file = await call<string | null>('pickImage', pickDir).catch((e) => {
      notifyError(e);
      return null;
    });
    if (file) onLogo(file);
  };
  // A game that isn't a bracket on the start.gg page: added to the tournament (its Upcoming Event too).
  const [game, setGame] = useState('');
  const added = state.events.filter((e) => e.key.startsWith('custom-'));
  const addGame = async () => {
    if (!game.trim()) return;
    try {
      const ev = await call<UpcomingState['events'][number]>('newGame', state.slug, game.trim(), Math.max(0, ...state.events.map((e) => e.order)) + 1);
      onEvents([...state.events, ev]);
      setGame('');
    } catch (e) {
      notifyError(e);
    }
  };
  const tours = tourNames(state);
  const tagValue = item.hashtag ?? autoTag;
  return (
    <Stack gap={8} style={{ padding: '8px 10px 10px', borderTop: '1px solid var(--afgc-line-soft)' }}>
      <Group gap={10} wrap="nowrap" align="flex-start">
        <div style={{ width: 96, height: 54, display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#000d2f', borderRadius: 6, flexShrink: 0 }}>
          {logoUrl ? (
            <img src={logoUrl} alt="" style={{ maxWidth: 88, maxHeight: 48 }} />
          ) : (
            <Text size="xs" c="dimmed">
              No logo
            </Text>
          )}
        </div>
        <Stack gap={6} style={{ flex: 1, minWidth: 0 }}>
          <Group gap={6} wrap="nowrap">
            <Button size="compact-xs" variant="default" onClick={() => void pick()}>
              Choose logo…
            </Button>
            <Tooltip label="Use the picture you copied">
              <Button size="compact-xs" variant="default" leftSection={<IconClipboard size={12} />} loading={getting === 'clipboard'} onClick={() => void importLogo('clipboard')}>
                Paste
              </Button>
            </Tooltip>
            {state.logo && (
              <Button size="compact-xs" variant="subtle" color="gray" onClick={() => onLogo('')}>
                No logo
              </Button>
            )}
          </Group>
          <Group gap={6} wrap="nowrap">
            <TextInput
              size="xs"
              style={{ flex: 1 }}
              placeholder="or paste a logo link (the organizer's site)"
              value={link}
              onChange={(e) => setLink(e.currentTarget.value)}
              onKeyDown={(e) => e.key === 'Enter' && link.trim() && void importLogo('url')}
            />
            <Button size="xs" variant="light" loading={getting === 'url'} disabled={!link.trim()} onClick={() => void importLogo('url')}>
              Get
            </Button>
          </Group>
        </Stack>
      </Group>
      <Group gap={10} align="flex-end" wrap="nowrap">
        <TextInput
          size="xs"
          style={{ flex: 1 }}
          label="Hashtag on this card"
          description={item.hashtag === undefined ? (autoTag ? 'From start.gg' : 'None on start.gg — type one to add it') : 'Yours'}
          placeholder="#HASHTAG"
          value={tagValue}
          onChange={(e) => {
            const v = e.currentTarget.value.replace(/\s+/g, '');
            onItem({ hashtag: v && !v.startsWith('#') ? `#${v}` : v });
          }}
        />
        {item.hashtag !== undefined && (
          <Button size="xs" variant="subtle" color="gray" onClick={() => onItem({ hashtag: undefined })}>
            Back to start.gg’s
          </Button>
        )}
      </Group>
      <div>
        <Group gap={6} wrap="nowrap" align="flex-end">
          <Autocomplete
            size="xs"
            style={{ flex: 1 }}
            label="Add a game"
            description="For a game that isn’t a bracket on its start.gg page."
            placeholder="Game name"
            data={gameList}
            value={game}
            onChange={setGame}
            onKeyDown={(e) => e.key === 'Enter' && void addGame()}
          />
          <Button size="xs" variant="light" leftSection={<IconPlus size={14} />} disabled={!game.trim()} onClick={() => void addGame()}>
            Add
          </Button>
        </Group>
        {added.length > 0 && (
          <Group gap={6} mt={6}>
            {added.map((e) => (
              <Badge
                key={e.key}
                variant="light"
                color="gray"
                rightSection={
                  <ActionIcon size={14} variant="transparent" color="gray" aria-label="Remove" onClick={() => onEvents(state.events.filter((x) => x.key !== e.key))}>
                    <IconTrash size={11} />
                  </ActionIcon>
                }
              >
                {e.label}
              </Badge>
            ))}
          </Group>
        )}
      </div>
      {tours.length > 0 ? (
        <Switch size="xs" label={`Show the tour: ${tours.join(', ')}`} checked={!item.hideTour} onChange={(e) => onItem({ hideTour: !e.currentTarget.checked })} />
      ) : (
        <Text size="xs" c="dimmed">
          Not marked as a pro tour stop. Set the tour on its games in the Upcoming Event page (Games tab) and press refresh.
        </Text>
      )}
    </Stack>
  );
}
