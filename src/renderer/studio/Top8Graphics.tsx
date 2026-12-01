// src/renderer/studio/Top8Graphics.tsx
//
// Top 8 graphics without the bracket screen: pick the event, then fill each
// slot from its player list (start.gg's Top 8 first; "Fill from start.gg" fills
// it all in), pick add characters (a team or a secondary), and the graphic draws
// beside it. The social post and "Send to Affinity" (your CSV files) are here
// too. Edits are kept per event.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Group, Loader, Menu, SegmentedControl, Select, Stack, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconArrowDown, IconArrowUp, IconArrowsExchange, IconCopy, IconDownload, IconPencil, IconPlus, IconRefresh, IconSend, IconX } from '@tabler/icons-react';
import type { StudioArt, StudioAssetRequest, StudioContext, StudioRosterEntry, StudioTop8, StudioTop8Player } from '../../shared/studio';
import { Panel } from '../components/ui';
import { notifyError, notifyOk } from '../lib/app-context';
import { useDebounced } from '../lib/hooks';
import { defaultPhase, orderPhases, type PhaseOption } from '../legacy/PhasePicker';
import { fetchFlags, resultsPost, top8Announcement, usePostSettings, withFlags } from '../legacy/posts';
import CharacterPicker from './CharacterPicker';
import GraphicStudio, { studioCall, useFacesVersion, type BuildArgs } from './GraphicStudio';
import { buildMatchups } from './matchups';
import { cropSizes } from './kit';
import { buildChampion, buildResults } from './results';

const inv = <T,>(channel: string, ...args: unknown[]) => window.afgc.invoke<T>(channel, ...args);

interface Tournament {
  tournament_id: number;
  name: string;
  slug?: string;
  start_at?: number;
  end_at?: number;
  event_count?: number;
}
interface EventRow {
  event_id: number;
  name: string;
  game_id: number | null;
  game_name?: string | null;
  num_entrants?: number | null;
}

const SETS = ['Winners Semi-Final 1', 'Winners Semi-Final 2', 'Losers Round 1 · A', 'Losers Round 1 · B'];
const SLOT_LABELS = ['Winners Semi 1 P1', 'Winners Semi 1 P2', 'Winners Semi 2 P1', 'Winners Semi 2 P2', 'Losers Semi 1 P1', 'Losers Semi 1 P2', 'Losers Semi 2 P1', 'Losers Semi 2 P2'];
const rosterCache = new Map<string, StudioRosterEntry[]>();

/* What you were working on, so leaving the page doesn't start you over (this computer only). */
const LAST_KEY = 'afgc.top8.last';
const PHASE_KEY = (eventId: string) => `afgc.top8.phase.${eventId}`;
interface LastTop8 {
  tournamentId?: string;
  eventId?: string;
  mode?: 'matchups' | 'results' | 'champion';
  showPast?: boolean;
  /** Tournaments you opened here, newest first. */
  recent?: string[];
}
/** Tab 1 keeps the old key, so what you had open before tabs comes back in it. */
const lastKey = (tab: string) => (tab === '1' ? LAST_KEY : `${LAST_KEY}.${tab}`);
function readLastTab(tab = '1'): LastTop8 {
  try {
    return JSON.parse(localStorage.getItem(lastKey(tab)) || '{}') || {};
  } catch {
    return {};
  }
}
function writeLastTab(p: Partial<LastTop8>, tab = '1') {
  try {
    localStorage.setItem(lastKey(tab), JSON.stringify({ ...readLastTab(tab), ...p }));
  } catch {
    /* storage off: nothing to remember */
  }
}
function readPhase(eventId: string): string | null {
  try {
    return localStorage.getItem(PHASE_KEY(eventId));
  } catch {
    return null;
  }
}
function writePhase(eventId: string, phase: string) {
  try {
    localStorage.setItem(PHASE_KEY(eventId), phase);
  } catch {
    /* ignore */
  }
}

const HOUR = 3600;
const DAY = 86400;
type When = 'live' | 'upcoming' | 'recent' | 'past';
function whenOf(t: Tournament, now: number): When {
  const start = t.start_at || 0;
  const end = Math.max(t.end_at || 0, start + 6 * HOUR);
  if (start > now) return 'upcoming';
  if (end + 6 * HOUR >= now) return 'live';
  if (end >= now - 10 * DAY) return 'recent';
  return 'past';
}
const fmtDay = (ts?: number) => (ts ? new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

function download(name: string, data: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8;' }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function Top8Editor({ tab, onLabel }: { tab: string; onLabel: (tab: string, label: string) => void }) {
  const readLast = () => readLastTab(tab);
  const writeLast = (p: Partial<LastTop8>) => writeLastTab(p, tab);
  const last = useRef(readLast()).current;
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [showCustom, setShowCustom] = useState(false);
  const [showPast, setShowPast] = useState(!!last.showPast);
  const [recentIds, setRecentIds] = useState<string[]>(last.recent || []);
  const [tournamentId, setTournamentIdRaw] = useState<string | null>(null);
  const setTournamentId = (v: string | null) => {
    setTournamentIdRaw(v);
    if (!v) return;
    const recent = [v, ...recentIds.filter((x) => x !== v)].slice(0, 6);
    setRecentIds(recent);
    writeLast({ tournamentId: v, recent });
  };
  const [events, setEvents] = useState<EventRow[]>([]);
  const [eventId, setEventId] = useState<string | null>(null);
  const [phases, setPhases] = useState<PhaseOption[]>([]);
  // The bracket picked, with the event it belongs to (so a new event never loads with the old bracket).
  const [picked, setPicked] = useState<{ eventId: string; phase: string } | null>(null);
  const phase = picked && picked.eventId === eventId ? picked.phase : null;
  const setPhase = (v: string) => {
    if (!eventId) return;
    setPicked({ eventId, phase: v });
    writePhase(eventId, v);
  };
  const [mode, setModeRaw] = useState<'matchups' | 'results' | 'champion'>(last.mode || 'matchups');
  // Champion uses the Results standings and edits.
  const dm: 'matchups' | 'results' = mode === 'matchups' ? 'matchups' : 'results';
  const setMode = (m: 'matchups' | 'results' | 'champion') => {
    setModeRaw(m);
    writeLast({ mode: m });
  };
  const [data, setData] = useState<StudioTop8 | null>(null);
  const [rawPlayers, setPlayers] = useState<StudioTop8Player[]>([]);
  const [loading, setLoading] = useState(false);
  const [roster, setRoster] = useState<StudioRosterEntry[]>([]);
  const [ctx, setCtx] = useState<StudioContext | null>(null);
  const [logoTick, setLogoTick] = useState(0);
  const [assets, setAssets] = useState<Record<string, StudioArt>>({});
  const [editing, setEditing] = useState<number | null>(null);
  const loadedKey = useRef('');

  // Every tournament with events; the picker shows live, upcoming and recent ones (past ones on request).
  useEffect(() => {
    inv<Tournament[]>('tournament:getAll', { limit: 5000 })
      .then((list) => {
        const usable = (list || []).filter((t) => (t.event_count ?? 1) > 0);
        setTournaments(usable);
        // Back to what you had open; else a live one, else the latest finished one, else the next one.
        const now = Date.now() / 1000;
        const real = usable.filter((t) => !t.slug?.startsWith('custom_'));
        const pick =
          usable.find((t) => String(t.tournament_id) === last.tournamentId) ||
          real.find((t) => whenOf(t, now) === 'live') ||
          real.find((t) => whenOf(t, now) === 'recent' || whenOf(t, now) === 'past') ||
          [...real].reverse().find((t) => whenOf(t, now) === 'upcoming') ||
          usable[0];
        if (pick) setTournamentIdRaw((cur) => cur || String(pick.tournament_id));
      })
      .catch(notifyError);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!tournamentId) return;
    setEvents([]);
    setEventId(null);
    inv<{ events: EventRow[] } | null>('tournament:get', Number(tournamentId))
      .then((t) => {
        const list = t?.events || [];
        setEvents(list);
        const back = list.find((e) => String(e.event_id) === readLast().eventId);
        const first = back || list[0];
        if (first) setEventId(String(first.event_id));
      })
      .catch(notifyError);
  }, [tournamentId]);

  useEffect(() => {
    if (!eventId) return;
    let live = true;
    setPhases([]);
    inv<PhaseOption[]>('top8:getPhases', Number(eventId))
      .then((list) => {
        if (!live) return;
        setPhases(list || []);
        // The bracket you picked for this event last time, if it's still there.
        const mine = readPhase(eventId);
        const ok = mine != null && (mine === '' || (list || []).some((p) => `${p.phase_name}|${p.phase_group}` === mine));
        setPicked({ eventId, phase: ok ? mine! : defaultPhase(list || []) || '' });
      })
      .catch(() => live && setPicked({ eventId, phase: '' }));
    return () => {
      live = false;
    };
  }, [eventId]);

  const tournament = tournaments.find((t) => String(t.tournament_id) === tournamentId) || null;
  // The tab's name: tournament and game.
  useEffect(() => {
    const ev = events.find((e) => String(e.event_id) === eventId);
    const game = ev?.game_name || '';
    onLabel(tab, tournament ? [tournament.name.replace(/\s+20\d\d$/, ''), game.split(':')[0]].filter(Boolean).join(' · ') : 'New Top 8');
  }, [tournament?.name, eventId, events]); // eslint-disable-line react-hooks/exhaustive-deps
  const event = events.find((e) => String(e.event_id) === eventId) || null;
  const gameId = data?.gameId ?? event?.game_id ?? null;
  const gameName = data?.gameName || event?.game_name || '';

  const req = useRef(0);
  const load = useCallback(
    async (refresh = false) => {
      if (!eventId || phase === null) return;
      const [phaseName, phaseGroup] = (phase || '|').split('|');
      const id = ++req.current;
      setLoading(true);
      try {
        const d = await studioCall<StudioTop8>('top8', Number(eventId), dm, phaseName, phaseGroup, refresh);
        if (id !== req.current) return; // a newer request is on its way
        loadedKey.current = `${eventId}|${dm}`;
        setData(d);
        setPlayers(d.players);
        setEditing(null);
      } catch (e) {
        notifyError(e, "Couldn't load the Top 8");
      } finally {
        setLoading(false);
      }
    },
    [eventId, dm, phase]
  );
  useEffect(() => {
    void load(false);
  }, [load]);

  // The game's characters for the pickers (again after you add one).
  const [rosterTick, setRosterTick] = useState(0);
  useEffect(() => {
    if (!gameName) return;
    const key = `${gameId}|${gameName}`;
    const hit = rosterTick ? undefined : rosterCache.get(key);
    if (hit) {
      setRoster(hit);
      return;
    }
    studioCall<StudioRosterEntry[]>('roster', gameId, gameName)
      .then((r) => {
        rosterCache.set(key, r);
        setRoster(r);
      })
      .catch(() => setRoster([]));
  }, [gameId, gameName, rosterTick]);

  // Event details and logos for the graphic.
  useEffect(() => {
    if (!eventId) return;
    let live = true;
    studioCall<StudioContext>('context', Number(eventId), tournament?.name || '', gameName)
      .then((c) => live && setCtx(c))
      .catch((e) => live && notifyError(e));
    return () => {
      live = false;
    };
  }, [eventId, tournament?.name, gameName, logoTick]);

  // Keep your edits for this event.
  // Tour points follow the placement (so a slot you fill, or a place you change, gets its points).
  const ptsTable = data?.pointsTable;
  const players = useMemo(
    () => rawPlayers.map((p) => (ptsTable && p.placement ? { ...p, points: ptsTable[p.placement.toLowerCase()] ?? p.points ?? 0 } : p)),
    [rawPlayers, ptsTable]
  );
  const toSave = useDebounced(players, 700);
  useEffect(() => {
    if (!eventId || !toSave.length || loadedKey.current !== `${eventId}|${dm}`) return;
    void studioCall('saveTop8', Number(eventId), dm, toSave).catch(() => undefined);
  }, [toSave]); // eslint-disable-line react-hooks/exhaustive-deps

  // Character art and flags, fetched again only when someone's characters or country change.
  const faces = useFacesVersion();
  const want = useMemo(() => `${mode}#` + players.map((p, i) => `${i}|${p.characters.join(',')}|${p.country || ''}`).join('#'), [players, mode]);
  useEffect(() => {
    let live = true;
    const reqs: StudioAssetRequest[] = [];
    players.forEach((p, i) => {
      // Your crops for this graphic's boxes ("framed 436x218" folders), for this player's team size.
      const crops = cropSizes(dm, p.characters.length);
      p.characters.forEach((c, k) => reqs.push({ key: `c${i}.${k}`, kind: 'character', game: gameName, character: c, crops }));
      if (p.country) reqs.push({ key: `f${i}`, kind: 'flag', country: p.country });
    });
    if (!reqs.length) {
      setAssets({});
      return;
    }
    studioCall<Record<string, StudioArt>>('assets', reqs)
      .then((r) => live && setAssets(r))
      .catch(() => live && setAssets({}));
    return () => {
      live = false;
    };
  }, [want, gameName, faces]); // eslint-disable-line react-hooks/exhaustive-deps

  const post = usePostSettings(eventId ? Number(eventId) : null, null, dm === 'results');
  const tagKey = post.hashtags.filter(Boolean).join('|');
  const noteKey = JSON.stringify(post.notes || {});
  const hashtags = useMemo(() => (tagKey ? tagKey.split('|') : []), [tagKey]);
  const notes = useMemo(() => JSON.parse(noteKey) as Record<string, string>, [noteKey]);

  const patch = (i: number, p: Partial<StudioTop8Player>) => setPlayers((list) => list.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const setChars = (i: number, chars: string[]) => {
    patch(i, { characters: chars, character: chars[0] || '' });
    const d = players[i]?.discriminator;
    if (d && gameId) void studioCall('saveTeam', d, gameId, chars).catch(() => undefined);
  };
  const swap = async (i: number, discriminator: string | null) => {
    if (!discriminator) {
      // Cleared: back to a blank slot.
      setPlayers((list) => list.map((x, k) => (k === i ? { discriminator: '', name: '', sponsor: '', social: '', country: '', character: '', characters: [], placement: x.placement, points: x.points } : x)));
      return;
    }
    try {
      const p = await studioCall<StudioTop8Player>('player', discriminator, gameId);
      // Their saved characters for this game come with them (the team you last gave them, else their main); change them freely.
      setPlayers((list) => list.map((x, k) => (k === i ? { ...p, placement: x.placement, points: x.points } : x)));
    } catch (e) {
      notifyError(e);
    }
  };

  const build = useCallback(
    (a: BuildArgs) => {
      if (!ctx || players.length !== 8) return [];
      const art: Record<number, StudioArt[]> = {};
      const flags: Record<number, string> = {};
      players.forEach((p, i) => {
        art[i] = p.characters.map((_, k) => assets[`c${i}.${k}`]).filter((x): x is StudioArt => !!x?.url);
        if (assets[`f${i}`]?.url) flags[i] = assets[`f${i}`].url;
      });
      const common = {
        theme: a.theme,
        tournament: ctx.tournament,
        game: ctx.game || gameName,
        gameShort: ctx.gameShort,
        date: a.showDate ? ctx.date : '',
        entrants: a.showEntrants ? ctx.entrants : 0,
        title: a.title,
        hashtags,
        logos: { tournament: ctx.tournamentLogo, game: ctx.gameLogo, tour: ctx.tourLogo, afgc: ctx.afgcLogo, light: ctx.logoLight },
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
      };
      const name = `${ctx.tournament} ${ctx.gameShort || gameName}`.trim();
      if (mode === 'matchups') return [{ name, svg: buildMatchups({ ...common, players, art, flags }) }];
      if (mode === 'champion') return [{ name, svg: buildChampion({ ...common, players, art, flags, notes, showPoints: a.showPoints, championStyle: a.championStyle }) }];
      return [{ name, svg: buildResults({ ...common, players, art, flags, notes, showPoints: a.showPoints, resultsStyle: a.resultsStyle }) }];
    },
    [ctx, players, assets, hashtags, notes, mode, gameName]
  );

  const warnings = useMemo(() => {
    const out: string[] = [];
    if (ctx && !ctx.tournamentLogo) out.push(`No logo for ${tournament?.name || ctx.tournament} in your tournament logos folder yet. Use Add logo or Paste logo.`);
    const empty = players.filter((p) => !p.name).length;
    if (empty) out.push(`${empty} spot${empty === 1 ? ' is' : 's are'} empty — pick the player in the list.`);
    const noChar = players.filter((p) => p.name && !p.characters.length).length;
    if (noChar) out.push(`${noChar} player${noChar === 1 ? ' has' : 's have'} no character yet, so they show their initial. Use + beside their name.`);
    const noArt = [...new Set(players.flatMap((p, i) => p.characters.filter((_, k) => Object.keys(assets).length && !assets[`c${i}.${k}`]?.url)))];
    if (noArt.length) out.push(`No art found for ${noArt.join(', ')} in your character images folder.`);
    return out;
  }, [players, assets, ctx, tournament?.name]);

  // ── posts and Affinity ──
  const forExport = () =>
    players.map((p) => ({ name: p.name, social: p.social || '', country: p.country || '', character: p.characters[0] || '', placement: p.placement || '', points: p.points || 0 }));
  const copyPost = async () => {
    const flags = await fetchFlags(players.map((p) => p.country || ''));
    const ps = players.map((p, i) => ({ ...p, flagEmoji: flags[i]?.emoji || '' }));
    const text =
      mode === 'matchups'
        ? top8Announcement({ game: gameName, tournament: tournament?.name || '', hashtags, players: ps })
        : resultsPost({
            game: gameName,
            tournament: tournament?.name || '',
            hashtags,
            winner: { name: ps.find((p) => p.placement === '1st')?.name || ps[0]?.name || '', social: ps.find((p) => p.placement === '1st')?.social || ps[0]?.social },
            players: ps.map((p) => ({ ...p, placement: p.placement || '' })),
            notes,
            showPoints: players.some((p) => (p.points || 0) > 0),
          });
    await navigator.clipboard.writeText(text);
    notifyOk('The post is on your clipboard.', 'Copied');
  };
  const sendToAffinity = async () => {
    try {
      const r = await inv<{ success: boolean; files?: string[]; warning?: string; message?: string }>('top8:writeGraphics', {
        kind: dm,
        eventId: Number(eventId),
        tournament: tournament?.name || '',
        gameName,
        hashtags,
        players: forExport(),
        notes,
      });
      if (r?.success && r.warning) notifyError(new Error(r.warning));
      else if (r?.success) notifyOk(`${(r.files || []).join(', ')} — Refresh then Generate in Affinity.`, 'Sent to Affinity');
      else notifyError(new Error(r?.message || 'Could not write the files'));
    } catch (e) {
      notifyError(e);
    }
  };
  const exportCsv = async () => {
    try {
      const list = await withFlags(forExport());
      const rows = list.map((p) => ({ ...p, character_image: '' }));
      const r =
        mode === 'matchups'
          ? await inv<{ success: boolean; data: string; fileName: string }>('top8:exportTop8', { players: rows, tournamentName: tournament?.name || '', gameName, logoPath: '', slots: SLOT_LABELS })
          : await inv<{ success: boolean; data: string; fileName: string }>('top8:exportResults', { players: rows, tournamentName: tournament?.name || '', gameName, logoPath: '', gameLogoPath: '' });
      if (r?.success) download(r.fileName, r.data);
    } catch (e) {
      notifyError(e);
    }
  };

  const tournamentOptions = useMemo(() => {
    const now = Date.now() / 1000;
    const shown = tournaments.filter((t) => showCustom || !t.slug?.startsWith('custom_'));
    const opt = (t: Tournament) => ({
      value: String(t.tournament_id),
      label: `${t.name}${t.slug?.startsWith('custom_') ? ' (custom)' : ''}${t.start_at ? ` · ${fmtDay(t.start_at)}` : ''}`,
    });
    const used = new Set<string>();
    const group = (name: string, list: Tournament[]) => {
      const items = list.filter((t) => !used.has(String(t.tournament_id))).map(opt);
      items.forEach((i) => used.add(i.value));
      return items.length ? [{ group: name, items }] : [];
    };
    const byId = new Map(shown.map((t) => [String(t.tournament_id), t]));
    const recent = recentIds.map((id) => byId.get(id)).filter((t): t is Tournament => !!t);
    const of = (w: When) => shown.filter((t) => whenOf(t, now) === w);
    // The one open now stays in the list even when it's in the past.
    const current = tournamentId ? byId.get(tournamentId) : undefined;
    return [
      ...group('Recently opened', recent),
      ...group('Live now', of('live')),
      ...group('Upcoming', [...of('upcoming')].sort((a, b) => (a.start_at || 0) - (b.start_at || 0))),
      ...group('Last 10 days', of('recent')),
      ...(showPast ? group('Past', of('past')) : current ? group('Open now', [current]) : []),
    ];
  }, [tournaments, showCustom, showPast, recentIds, tournamentId]);
  const ordered = orderPhases(phases);
  const phaseOptions = ordered.map((p) => {
    const groups = ordered.filter((x) => x.phase_name === p.phase_name).length;
    return { value: `${p.phase_name}|${p.phase_group}`, label: groups > 1 ? `${p.phase_name} · pool ${p.phase_group}` : p.phase_name };
  });
  // Each slot's player list: start.gg's Top 8 first, then everyone else in the bracket.
  const entrantOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of data?.entrants || []) map.set(e.discriminator, e.gamertag);
    for (const p of players) if (p.discriminator) map.set(p.discriminator, p.name);
    const top = new Set(data?.topOptions || []);
    const all = [...map.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label));
    const first = all.filter((o) => top.has(o.value));
    const rest = all.filter((o) => !top.has(o.value));
    if (!first.length) return all;
    return [{ group: 'start.gg Top 8', items: first }, ...(rest.length ? [{ group: 'Everyone else', items: rest }] : [])];
  }, [data?.entrants, data?.topOptions, players]);

  // Two slots trade players (with their characters and details); each slot keeps its own placement and points.
  const trade = (i: number, j: number) =>
    setPlayers((list) => {
      if (!list[i] || !list[j] || i === j) return list;
      const a = { ...list[j], placement: list[i].placement, points: list[i].points };
      const b = { ...list[i], placement: list[j].placement, points: list[j].points };
      return list.map((x, k) => (k === i ? a : k === j ? b : x));
    });
  const slotLabel = (k: number) => (dm === 'results' ? (players[k]?.placement || '').toUpperCase() || `#${k + 1}` : `Match ${Math.floor(k / 2) + 1} · P${(k % 2) + 1}`);
  const row = (i: number, label: string) => {
    const p = players[i];
    if (!p) return null;
    return (
      <div key={i} style={{ padding: '6px 0', borderTop: '1px solid var(--afgc-line-soft)' }}>
        <Group gap={8} wrap="nowrap" align="center">
          <Badge variant={label === '1ST' ? 'filled' : 'light'} color={label === '1ST' ? 'yellow' : 'gray'} w={54} style={{ flexShrink: 0 }}>
            {label}
          </Badge>
          <Select
            size="xs"
            w={190}
            searchable
            placeholder="Pick the player"
            value={p.discriminator || null}
            clearable
            data={entrantOptions}
            nothingFoundMessage="Not in this bracket"
            onChange={(v) => void swap(i, v)}
            style={{ flexShrink: 0 }}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <CharacterPicker roster={roster} value={p.characters} onChange={(c) => setChars(i, c)} disabled={!p.name} gameName={gameName} player={p.name} onRosterChanged={() => setRosterTick((t) => t + 1)} />
          </div>
          {dm === 'results' && (
            <Group gap={0} wrap="nowrap" style={{ flexShrink: 0 }}>
              <Tooltip label="Move up a place (swaps with the player above)">
                <ActionIcon variant="subtle" size="sm" disabled={i === 0} onClick={() => trade(i, i - 1)} aria-label="Move up">
                  <IconArrowUp size={14} />
                </ActionIcon>
              </Tooltip>
              <Tooltip label="Move down a place (swaps with the player below)">
                <ActionIcon variant="subtle" size="sm" disabled={i >= players.length - 1} onClick={() => trade(i, i + 1)} aria-label="Move down">
                  <IconArrowDown size={14} />
                </ActionIcon>
              </Tooltip>
            </Group>
          )}
          <Menu position="bottom-end" withinPortal shadow="md">
            <Menu.Target>
              <ActionIcon variant="subtle" size="sm" title="Swap with another slot" aria-label="Swap with another slot" style={{ flexShrink: 0 }}>
                <IconArrowsExchange size={15} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Label>Swap {p.name || 'this slot'} with</Menu.Label>
              {players.map((o, k) =>
                k === i ? null : (
                  <Menu.Item key={k} onClick={() => trade(i, k)}>
                    {slotLabel(k)} · {o.name || 'empty'}
                  </Menu.Item>
                )
              )}
            </Menu.Dropdown>
          </Menu>
          <Tooltip label="Change the name, sponsor, social or country on this graphic">
            <ActionIcon variant={editing === i ? 'light' : 'subtle'} onClick={() => setEditing(editing === i ? null : i)} aria-label="Edit details">
              <IconPencil size={15} />
            </ActionIcon>
          </Tooltip>
        </Group>
        {editing !== i && (p.social || p.country || p.sponsor) && (
          <Text size="xs" c="dimmed" ml={62} mt={2} truncate>
            {[p.sponsor, p.country, p.social, dm === 'results' && p.points ? `${p.points} pts` : ''].filter(Boolean).join(' · ')}
          </Text>
        )}
        {editing === i && (
          <Group gap={6} mt={6} ml={62} grow>
            <TextInput size="xs" label="Name" value={p.name} onChange={(e) => patch(i, { name: e.currentTarget.value })} />
            <TextInput size="xs" label="Sponsor" value={p.sponsor || ''} onChange={(e) => patch(i, { sponsor: e.currentTarget.value })} />
            <TextInput size="xs" label="Social" value={p.social || ''} onChange={(e) => patch(i, { social: e.currentTarget.value })} />
            <TextInput size="xs" label="Country" value={p.country || ''} onChange={(e) => patch(i, { country: e.currentTarget.value })} />
            {dm === 'results' && <TextInput size="xs" label="Place" value={p.placement || ''} onChange={(e) => patch(i, { placement: e.currentTarget.value.toLowerCase() })} />}
          </Group>
        )}
      </div>
    );
  };

  return (
    <div>
      <Panel>
        <Group align="flex-end" gap="sm" wrap="wrap">
          <Select
            label="Tournament"
            style={{ flex: 2, minWidth: 260 }}
            searchable
            value={tournamentId}
            onChange={setTournamentId}
            data={tournamentOptions}
            nothingFoundMessage={showPast ? 'No tournaments' : 'Not live, upcoming or recent: turn on “Include past tournaments”'}
            placeholder="Search tournaments"
            maxDropdownHeight={420}
          />
          <Select
            label="Event"
            style={{ flex: 1, minWidth: 200 }}
            value={eventId}
            onChange={(v) => {
              setEventId(v);
              if (v) writeLast({ eventId: v });
            }}
            data={events.map((e) => ({ value: String(e.event_id), label: `${e.game_name || e.name}${e.num_entrants ? ` · ${e.num_entrants}` : ''}` }))}
            nothingFoundMessage="No events"
          />
          <Select
            label="Top 8 bracket"
            style={{ flex: 1, minWidth: 170 }}
            value={phase || null}
            onChange={(v) => setPhase(v || '')}
            data={phaseOptions}
            placeholder={phases.length ? 'Pick the bracket' : 'From the standings'}
            disabled={!phaseOptions.length}
          />
          <SegmentedControl
            value={mode}
            onChange={(v) => setMode(v as typeof mode)}
            data={[
              { value: 'matchups', label: 'Top 8 matchups' },
              { value: 'results', label: 'Top 8 results' },
              { value: 'champion', label: 'Champion' },
            ]}
          />
        </Group>
        <Group justify="space-between" mt={8}>
          <Group gap="md">
            <Switch
              size="xs"
              label="Include past tournaments"
              checked={showPast}
              onChange={(e) => {
                setShowPast(e.currentTarget.checked);
                writeLast({ showPast: e.currentTarget.checked });
              }}
            />
            <Switch size="xs" label="Show custom tournaments" checked={showCustom} onChange={(e) => setShowCustom(e.currentTarget.checked)} />
          </Group>
          {data && (
            <Text size="xs" c="dimmed">
              {data.message}
            </Text>
          )}
        </Group>
      </Panel>

      {loading && !data && (
        <Group mt="lg" gap="xs">
          <Loader size="sm" />
          <Text c="dimmed" size="sm">
            Reading the Top 8…
          </Text>
        </Group>
      )}

      {data && players.length === 8 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(520px, 1fr) minmax(460px, 1.15fr)', gap: 16, marginTop: 16, alignItems: 'start' }}>
          <Stack gap={12} className="split-col">
            <Panel
              title={mode === 'matchups' ? 'Players and characters' : 'Final standings and characters'}
              actions={
                <Tooltip label="Fill all 8 players and their characters from start.gg (your picks here are replaced)">
                  <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconRefresh size={13} />} onClick={() => void load(true)} loading={loading}>
                    Fill from start.gg
                  </Button>
                </Tooltip>
              }
            >
              <Text size="xs" c="dimmed" mb={6}>
                A player you pick comes with the characters already saved for them; change them if they played something else. Characters you pick are saved to the player for this game (first = main), so the next Top 8 and the leaderboards already have them. Up to 4 each, for teams.
              </Text>
              {mode === 'matchups'
                ? SETS.map((label, m) => (
                    <div key={label} style={{ marginBottom: 8 }}>
                      <Text size="xs" fw={700} c="dimmed" tt="uppercase" mt={4}>
                        {label}
                      </Text>
                      {row(m * 2, 'P1')}
                      {row(m * 2 + 1, 'P2')}
                    </div>
                  ))
                : players.map((p, i) => row(i, (p.placement || '').toUpperCase() || `#${i + 1}`))}
            </Panel>
            <Panel title="Post and Affinity">
              {eventId && post.fields}
              <Group gap={8}>
                <Button size="xs" leftSection={<IconSend size={14} />} onClick={() => void sendToAffinity()} title="Writes the Top 8 CSV files your Affinity v2 file reads (csv\v2)">
                  Send to Affinity
                </Button>
                <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} onClick={() => void copyPost()}>
                  Copy post
                </Button>
                <Button size="xs" variant="default" leftSection={<IconDownload size={14} />} onClick={() => void exportCsv()}>
                  Export CSV
                </Button>
              </Group>
            </Panel>
          </Stack>
          <div className="split-col">
            <Panel title={mode === 'matchups' ? 'Graphic: Top 8 Matchups' : mode === 'champion' ? 'Graphic: Champion' : 'Graphic: Top 8 Results'}>
              {!ctx && <Loader size="sm" />}
              {ctx && (
                <GraphicStudio
                  kind={mode}
                  prefsKey={`event.${eventId}`}
                  prefs={ctx.prefs}
                  suggestedTheme={ctx.suggestedTheme}
                  tour={ctx.tour}
                  texture={ctx.texture}
                  fileTitle={`${ctx.tournament} ${ctx.gameShort || gameName}`.trim()}
                  place={{ event: tournament?.name || ctx.tournament, startAt: tournament?.start_at ?? null, timezone: (tournament as { timezone?: string | null } | null)?.timezone ?? null, game: ctx.gameShort || gameName }}
                  build={build}
                  showPointsToggle={mode !== 'matchups'}
                  entrantsToggle
                  titlePlaceholder={mode === 'matchups' ? 'TOP 8 MATCHUPS' : mode === 'champion' ? 'CHAMPION' : 'TOP 8 RESULTS'}
                  warnings={warnings}
                  logo={{ tournament: tournament?.name || ctx.tournament, found: !!ctx.tournamentLogo, onChange: () => setLogoTick((n) => n + 1) }}
                />
              )}
            </Panel>
          </div>
        </div>
      )}

      {data && players.length !== 8 && (
        <Alert mt="md" color="yellow" icon={<IconAlertTriangle size={16} />}>
          {data.message}
        </Alert>
      )}
    </div>
  );
}

/* ───────────── several Top 8s at once (tabs) ───────────── */

const TABS_KEY = 'afgc.top8.tabs';
function readTabs(): string[] {
  try {
    const l = JSON.parse(localStorage.getItem(TABS_KEY) || '[]');
    return Array.isArray(l) && l.length ? l.map(String) : ['1'];
  } catch {
    return ['1'];
  }
}

export default function Top8Graphics() {
  const [tabs, setTabsRaw] = useState<string[]>(readTabs);
  const [active, setActive] = useState<string>(() => {
    try {
      return localStorage.getItem(`${TABS_KEY}.active`) || readTabs()[0];
    } catch {
      return readTabs()[0];
    }
  });
  const [labels, setLabels] = useState<Record<string, string>>({});
  const setTabs = (l: string[]) => {
    setTabsRaw(l);
    try {
      localStorage.setItem(TABS_KEY, JSON.stringify(l));
    } catch {
      /* storage off */
    }
  };
  const pick = (id: string) => {
    setActive(id);
    try {
      localStorage.setItem(`${TABS_KEY}.active`, id);
    } catch {
      /* storage off */
    }
  };
  const onLabel = useCallback((id: string, label: string) => setLabels((m) => (m[id] === label ? m : { ...m, [id]: label })), []);
  const add = () => {
    const id = String(Date.now());
    setTabs([...tabs, id]);
    pick(id);
  };
  const close = (id: string) => {
    const left = tabs.filter((x) => x !== id);
    const next = left.length ? left : ['1'];
    setTabs(next);
    if (active === id) pick(next[Math.max(0, tabs.indexOf(id) - 1)] || next[0]);
    if (id !== '1')
      try {
        localStorage.removeItem(lastKey(id));
      } catch {
        /* storage off */
      }
  };
  const shown = tabs.includes(active) ? active : tabs[0];
  return (
    <Stack gap="sm">
      <Group gap={6} wrap="wrap">
        {tabs.map((id, i) => (
          <Group
            key={id}
            gap={4}
            wrap="nowrap"
            onClick={() => pick(id)}
            style={{
              cursor: 'pointer',
              padding: '5px 8px 5px 12px',
              borderRadius: 8,
              border: `1px solid ${id === shown ? 'var(--mantine-color-pink-5, #f06595)' : 'var(--afgc-line-soft, #2a3350)'}`,
              background: id === shown ? 'rgba(240,101,149,0.12)' : 'transparent',
              maxWidth: 300,
            }}
          >
            <Text size="sm" fw={id === shown ? 650 : 500} truncate>
              {labels[id] || `Top 8 ${i + 1}`}
            </Text>
            {tabs.length > 1 && (
              <Tooltip label="Close this tab (its picks stay saved with the event)">
                <ActionIcon
                  size="xs"
                  variant="subtle"
                  color="gray"
                  onClick={(e) => {
                    e.stopPropagation();
                    close(id);
                  }}
                  aria-label="Close tab"
                >
                  <IconX size={12} />
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        ))}
        <Tooltip label="Open another Top 8 next to this one">
          <Button size="xs" variant="subtle" leftSection={<IconPlus size={14} />} onClick={add}>
            New tab
          </Button>
        </Tooltip>
      </Group>
      {tabs.map((id) => (
        <div key={id} style={{ display: id === shown ? 'block' : 'none' }}>
          <Top8Editor tab={id} onLabel={onLabel} />
        </div>
      ))}
    </Stack>
  );
}
