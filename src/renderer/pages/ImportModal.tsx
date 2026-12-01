// src/renderer/pages/ImportModal.tsx
//
// Getting tournaments in from start.gg: paste a link, search by date and game,
// or seed an upcoming event by world rating.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Anchor,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  MultiSelect,
  NumberInput,
  ScrollArea,
  SegmentedControl,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { IconBan, IconCheck, IconExternalLink, IconLink, IconListNumbers, IconRadar2, IconSearch, IconUserPlus } from '@tabler/icons-react';
import type { DiscoverResult, DiscoverTournament, ImportPreview, ImportPreviewEvent, SeedResult } from '../../shared/api';
import type { ImportIntent } from '../lib/app-context';
import { notifyInfo, useApp } from '../lib/app-context';
import { api } from '../lib/api';
import { useQuery } from '../lib/hooks';
import { formatRange, num, plural, relative } from '../lib/format';
import { EmptyState } from '../components/ui';
import { SeedResults } from './tournaments/SeedResults';
import { ErrorNote, GameChip, Z_OVER_DRAWER, dayRange, gameOptions, locationText, useEscapeToClose, useTrackedGames } from './tournaments/shared';
import '../styles/tournaments.css';

type Tab = 'link' | 'discover' | 'seed' | 'follow';

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const DAY = 86400;
const nowSec = () => Math.floor(Date.now() / 1000);

/* ───────────── from a link ───────────── */

function GameStatusBadge({ e }: { e: ImportPreviewEvent }) {
  if (e.resolvedGameId == null)
    return (
      <Tooltip label="start.gg didn’t say which game this is and the name didn’t match one you track" multiline w={240}>
        <Badge size="sm" color="gray" variant="outline">
          Unknown game
        </Badge>
      </Tooltip>
    );
  if (e.gameStatus === 'active')
    return (
      <Badge size="sm" color="mint" variant="light">
        Tracked
      </Badge>
    );
  if (e.gameStatus === 'new' || e.gameStatus === 'pending')
    return (
      <Tooltip label="Track or block this game above before you import" multiline w={240}>
        <Badge size="sm" color="gold" variant="light">
          New game
        </Badge>
      </Tooltip>
    );
  return (
    <Tooltip label="This game is waiting for review on the Games page" multiline w={240}>
      <Badge size="sm" color="gold" variant="light">
        Not tracked yet
      </Badge>
    </Tooltip>
  );
}

/** Games in the tournament you haven't decided on: track or block them before importing. */
function NewGamesPanel({ games, onDecided }: { games: NonNullable<ImportPreview['newGames']>; onDecided: (gameId: number, decision: 'track' | 'block') => void }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!games.length) return null;
  const decide = async (g: (typeof games)[number], decision: 'track' | 'block') => {
    setBusy(g.gameId);
    setError(null);
    try {
      await api.games.decideNew(g.gameId, g.name, decision);
      onDecided(g.gameId, decision);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="list-box" style={{ padding: '10px 12px', borderColor: 'var(--mantine-color-gold-8, #8a6d1f)' }}>
      <Text size="sm" fw={600} mb={2}>
        {games.length === 1 ? 'A game you haven’t decided on' : `${games.length} games you haven’t decided on`}
      </Text>
      <Text size="xs" c="dimmed" mb={8}>
        Track it to import its events, or block it so it never shows up again. Nothing is imported until you press Import.
      </Text>
      <Stack gap={6}>
        {games.map((g) => (
          <Group key={g.gameId} justify="space-between" wrap="nowrap" gap="sm">
            <div style={{ minWidth: 0 }}>
              <Text size="sm" fw={600} className="truncate">
                {g.name}
              </Text>
              <Text size="xs" c="dimmed">
                {plural(g.events, 'event')} here{g.status === 'pending' ? ' · already waiting in Games → Needs review' : ''}
              </Text>
            </div>
            <Group gap={6} wrap="nowrap">
              <Button size="xs" variant="light" color="mint" leftSection={<IconCheck size={14} />} loading={busy === g.gameId} disabled={busy != null} onClick={() => decide(g, 'track')}>
                Track
              </Button>
              <Button size="xs" variant="light" color="red" leftSection={<IconBan size={14} />} disabled={busy != null} onClick={() => decide(g, 'block')}>
                Block
              </Button>
            </Group>
          </Group>
        ))}
      </Stack>
      {error && (
        <Text size="xs" c="red" mt={6}>
          {error}
        </Text>
      )}
    </div>
  );
}

function LinkTab({ initialUrl, focus, onDone, onOpenSettings }: { initialUrl: string; focus: boolean; onDone: () => void; onOpenSettings: () => void }) {
  const app = useApp();
  const [url, setUrl] = useState(initialUrl);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = async (value: string, keep?: { selected: Set<number>; tracked?: number }) => {
    const v = value.trim();
    if (!v) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const p = await api.importer.preview(v);
      if (id !== seq.current) return;
      setPreview(p);
      if (keep) {
        // After tracking or blocking a game: keep your ticks, tick the newly tracked game's events.
        const ids = new Set(p.events.map((e) => e.id));
        const next = new Set([...keep.selected].filter((x) => ids.has(x)));
        for (const e of p.events) if (keep.tracked != null && e.resolvedGameId === keep.tracked) next.add(e.id);
        setSelected(next);
      } else setSelected(new Set(p.events.filter((e) => e.selected).map((e) => e.id)));
    } catch (e) {
      if (id !== seq.current) return;
      setPreview(null);
      setError(message(e));
    } finally {
      if (id === seq.current) setLoading(false);
    }
  };

  useEffect(() => {
    if (initialUrl) void load(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const importable = preview?.events.filter((e) => e.resolvedGameId != null) || [];
  const toggle = (id: number, on: boolean) =>
    setSelected((s) => {
      const n = new Set(s);
      on ? n.add(id) : n.delete(id);
      return n;
    });
  const allOn = importable.length > 0 && importable.every((e) => selected.has(e.id));

  const run = async () => {
    if (!preview || !selected.size) return;
    setImporting(true);
    try {
      await api.importer.importTournaments([{ slug: preview.tournament.slug, eventIds: [...selected] }]);
      notifyInfo(`${preview.tournament.name} is importing in the background. Progress is in Tasks.`, 'Import started');
      onDone();
    } catch (e) {
      setError(message(e));
    } finally {
      setImporting(false);
    }
  };

  const decided = (gameId: number, decision: 'track' | 'block') => {
    if (!preview) return;
    const name = preview.newGames?.find((g) => g.gameId === gameId)?.name || 'The game';
    notifyInfo(decision === 'track' ? `Now tracking ${name}.` : `${name} is on your block list. Its events won’t show up again.`, decision === 'track' ? 'Tracked' : 'Blocked');
    void load(preview.tournament.slug, { selected, tracked: decision === 'track' ? gameId : undefined });
  };

  const blockTournament = async () => {
    if (!preview) return;
    const t = preview.tournament;
    const { confirmed } = await app.confirm({
      title: `Block ${t.name}?`,
      danger: true,
      message: t.alreadyImported
        ? 'It goes on your block list and is removed from your database with its events. Imports and searches skip it from now on.'
        : 'It goes on your block list. Imports and searches skip it from now on.',
      confirmLabel: 'Block tournament',
    });
    if (!confirmed) return;
    try {
      await api.games.blockTournament(t.id, t.name);
      notifyInfo(`${t.name} is on your block list.`, 'Blocked');
      void load(t.slug);
    } catch (e) {
      setError(message(e));
    }
  };

  const unblockTournament = async () => {
    if (!preview) return;
    try {
      await api.games.unblockTournament(preview.tournament.id);
      void load(preview.tournament.slug);
    } catch (e) {
      setError(message(e));
    }
  };

  const refreshing = preview ? [...selected].filter((id) => preview.events.find((e) => e.id === id)?.alreadyImported).length : 0;
  const t = preview?.tournament;

  return (
    <Stack gap="md">
      <Group gap="xs" wrap="nowrap" align="flex-end">
        <TextInput
          style={{ flex: 1 }}
          label="Tournament link"
          placeholder="https://www.start.gg/tournament/…"
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && load(url)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (/start\.gg\/tournament\//i.test(text)) setTimeout(() => load(text), 0);
          }}
          leftSection={<IconLink size={15} />}
          data-autofocus={focus || undefined}
        />
        <Button variant="default" onClick={() => load(url)} loading={loading} disabled={!url.trim()}>
          Look up
        </Button>
      </Group>

      {error && <ErrorNote message={error} onOpenSettings={onOpenSettings} />}

      {!preview && !error && !loading && (
        <Text size="sm" c="dimmed">
          Paste a start.gg tournament link to see its events. Events of games you track are ticked for you, and blocked games never show up.
        </Text>
      )}

      {preview && t && (
        <>
          <div className="imp-summary">
            <Group justify="space-between" wrap="nowrap" align="flex-start" gap="md">
              <div style={{ minWidth: 0 }}>
                <Text className="display" fw={650} size="xl" lh={1.2}>
                  {t.name}
                </Text>
                <Group gap="md" mt={4}>
                  <Text size="sm" c="dimmed">
                    {formatRange(t.startAt, t.endAt)}
                  </Text>
                  <Text size="sm" c="dimmed">
                    {locationText(t)}
                  </Text>
                  {t.attendees ? (
                    <Text size="sm" c="dimmed">
                      {num(t.attendees)} attendees
                    </Text>
                  ) : null}
                  {t.url && (
                    <Anchor component="button" type="button" size="sm" onClick={() => api.app.openExternal(t.url)}>
                      <Group gap={4} wrap="nowrap">
                        start.gg <IconExternalLink size={13} />
                      </Group>
                    </Anchor>
                  )}
                </Group>
              </div>
              <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
                {t.alreadyImported && (
                  <Badge color="azure" variant="light">
                    In your database
                  </Badge>
                )}
                {t.blocked ? (
                  <Button size="xs" variant="default" onClick={unblockTournament}>
                    Unblock
                  </Button>
                ) : (
                  <Tooltip label="Never import this tournament (for side events or events you don’t cover)" multiline w={220}>
                    <Button size="xs" variant="subtle" color="red" leftSection={<IconBan size={14} />} onClick={blockTournament}>
                      Block tournament
                    </Button>
                  </Tooltip>
                )}
              </Group>
            </Group>
          </div>

          {!t.blocked && <NewGamesPanel games={preview.newGames || []} onDecided={decided} />}

          <div>
            <Group justify="space-between" mb={6}>
              <Text size="sm" fw={600}>
                {preview.events.length === 1 ? '1 event' : `${preview.events.length} events`}
              </Text>
              {importable.length > 1 && (
                <Anchor
                  component="button"
                  type="button"
                  size="xs"
                  onClick={() => setSelected(allOn ? new Set() : new Set(importable.map((e) => e.id)))}
                >
                  {allOn ? 'Select none' : 'Select all'}
                </Anchor>
              )}
            </Group>
            {preview.events.length === 0 ? (
              <div className="list-box">
                <EmptyState title="No events to import">
                  {t.blocked
                    ? 'This tournament is on your block list. Unblock it to import it.'
                    : preview.hiddenBlocked
                      ? 'Every event here is for a game you blocked.'
                      : 'This tournament has no events on start.gg yet.'}
                </EmptyState>
              </div>
            ) : (
              <div className="list-box">
                <ScrollArea.Autosize mah="38vh" type="auto">
                  {preview.events.map((e) => {
                    const can = e.resolvedGameId != null;
                    const renamed = e.resolvedGameName && e.resolvedGameName !== e.gameName;
                    return (
                      <label key={e.id} className="imp-event" data-disabled={!can}>
                        <Checkbox checked={selected.has(e.id)} disabled={!can} onChange={(ev) => toggle(e.id, ev.currentTarget.checked)} aria-label={e.name} />
                        <div style={{ minWidth: 0 }}>
                          <Text size="sm" fw={600} className="truncate">
                            {e.name}
                          </Text>
                          <Text size="xs" c="dimmed" className="truncate">
                            {renamed ? (
                              <>
                                start.gg says “{e.gameName}”, matched to <b style={{ color: 'var(--afgc-text)' }}>{e.resolvedGameName}</b>
                              </>
                            ) : (
                              e.gameName
                            )}
                          </Text>
                        </div>
                        <Group gap={6} wrap="nowrap" justify="flex-end">
                          {e.alreadyImported && (
                            <Badge size="sm" color="azure" variant="outline">
                              Imported, will refresh
                            </Badge>
                          )}
                          <GameStatusBadge e={e} />
                        </Group>
                        <Text size="xs" c="dimmed" ta="right" className="num">
                          {e.entrants != null ? `${num(e.entrants)} entrants` : '–'}
                        </Text>
                      </label>
                    );
                  })}
                </ScrollArea.Autosize>
              </div>
            )}
            {preview.hiddenBlocked > 0 && (
              <Text size="xs" c="dimmed" mt={6}>
                {preview.hiddenBlocked === 1 ? '1 event of a blocked game is hidden.' : `${preview.hiddenBlocked} events of blocked games are hidden.`}
              </Text>
            )}
          </div>

          <Group justify="space-between">
            <Text size="xs" c="dimmed">
              {selected.size && refreshing ? `${plural(refreshing, 'event')} already in your database will be refreshed.` : ''}
            </Text>
            <Button onClick={run} loading={importing} disabled={!selected.size}>
              {selected.size ? `Import ${plural(selected.size, 'event')}` : 'Import'}
            </Button>
          </Group>
        </>
      )}
    </Stack>
  );
}

/* ───────────── find new events ───────────── */

type Preset = 'past7' | 'past30' | 'next30' | 'custom';
const PRESETS: Array<{ value: Preset; label: string }> = [
  { value: 'past7', label: 'Last 7 days' },
  { value: 'past30', label: 'Last 30 days' },
  { value: 'next30', label: 'Next 30 days' },
  { value: 'custom', label: 'Custom' },
];

const toInputDate = (ts: number) => {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fromInputDate = (s: string, endOfDay = false) => {
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  const date = endOfDay ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d);
  return Math.floor(date.getTime() / 1000);
};

function rangeFor(preset: Preset, from: string, to: string): { from: number; to: number } | null {
  const n = nowSec();
  if (preset === 'past7') return { from: n - 7 * DAY, to: n };
  if (preset === 'past30') return { from: n - 30 * DAY, to: n };
  if (preset === 'next30') return { from: n, to: n + 30 * DAY };
  const a = fromInputDate(from);
  const b = fromInputDate(to, true);
  return a && b && b > a ? { from: a, to: b } : null;
}

/** Event IDs worth importing: new ones, or all of them when nothing is new (a refresh). */
function wantedEvents(t: DiscoverTournament): number[] {
  const fresh = t.events.filter((e) => !e.alreadyImported).map((e) => e.id);
  return fresh.length ? fresh : t.events.map((e) => e.id);
}

function DiscoverTab({ onDone, onOpenSettings }: { onDone: () => void; onOpenSettings: () => void }) {
  const settings = useQuery(() => api.settings.get(), []);
  const { games, all: allGames, loading: gamesLoading } = useTrackedGames();
  const abbrById = useMemo(() => new Map(allGames.map((g) => [g.gameId, g.abbr || g.name])), [allGames]);
  const [preset, setPreset] = useState<Preset>('next30');
  const [from, setFrom] = useState(toInputDate(nowSec() - 14 * DAY));
  const [to, setTo] = useState(toInputDate(nowSec() + 14 * DAY));
  const [gameIds, setGameIds] = useState<string[]>([]);
  const [minEntrants, setMinEntrants] = useState<number | null>(null);
  const [includeOnline, setIncludeOnline] = useState<boolean | null>(null);
  const [result, setResult] = useState<DiscoverResult | null>(null);
  const [checked, setChecked] = useState<Set<number>>(new Set());
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!settings.data) return;
    setMinEntrants((v) => (v == null ? settings.data!.discoverMinEntrants : v));
    setIncludeOnline((v) => (v == null ? settings.data!.discoverIncludeOnline : v));
  }, [settings.data]);

  const range = rangeFor(preset, from, to);
  const search = async () => {
    if (!range) return;
    setLoading(true);
    setError(null);
    try {
      const r = await api.importer.discover({
        from: range.from,
        to: range.to,
        gameIds: gameIds.length ? gameIds.map(Number) : undefined,
        minEntrants: minEntrants ?? undefined,
        includeOnline: includeOnline ?? undefined,
      });
      setResult(r);
      // Pre-tick everything with something new in it.
      setChecked(new Set(r.tournaments.filter((t) => t.events.some((e) => !e.alreadyImported)).map((t) => t.id)));
    } catch (e) {
      setResult(null);
      setError(message(e));
    } finally {
      setLoading(false);
    }
  };

  const list = result?.tournaments || [];
  const fresh = list.filter((t) => t.events.some((e) => !e.alreadyImported));
  const toggle = (id: number, on: boolean) =>
    setChecked((s) => {
      const n = new Set(s);
      on ? n.add(id) : n.delete(id);
      return n;
    });

  const run = async () => {
    const requests = list.filter((t) => checked.has(t.id)).map((t) => ({ slug: t.slug, eventIds: wantedEvents(t) }));
    if (!requests.length) return;
    setImporting(true);
    try {
      await api.importer.importTournaments(requests);
      notifyInfo(`${plural(requests.length, 'tournament')} importing in the background. Progress is in Tasks.`, 'Import started');
      onDone();
    } catch (e) {
      setError(message(e));
    } finally {
      setImporting(false);
    }
  };

  const gameData = gameOptions(games);

  return (
    <Stack gap="md">
      <Group gap="sm" align="flex-end" wrap="wrap">
        <div>
          <Text size="sm" fw={500} mb={4}>
            When
          </Text>
          <SegmentedControl size="sm" data={PRESETS} value={preset} onChange={(v) => setPreset(v as Preset)} />
        </div>
        {preset === 'custom' && (
          <Group gap={6} wrap="nowrap" align="flex-end">
            <TextInput type="date" label="From" value={from} onChange={(e) => setFrom(e.currentTarget.value)} w={150} />
            <TextInput type="date" label="To" value={to} onChange={(e) => setTo(e.currentTarget.value)} w={150} error={!range ? ' ' : undefined} />
          </Group>
        )}
      </Group>
      <Group gap="sm" align="flex-end" wrap="nowrap">
        <MultiSelect
          style={{ flex: 1 }}
          label="Games"
          data={gameData}
          value={gameIds}
          onChange={setGameIds}
          placeholder={gameIds.length ? undefined : `All ${games.length} tracked games`}
          searchable
          clearable
          hidePickedOptions
          maxDropdownHeight={260}
          nothingFoundMessage="No tracked game by that name"
        />
        <NumberInput
          label="Min. entrants"
          value={minEntrants ?? ''}
          onChange={(v) => setMinEntrants(typeof v === 'number' ? v : Number(v) || 0)}
          min={0}
          max={5000}
          w={120}
        />
        <Switch label="Online events" checked={!!includeOnline} onChange={(e) => setIncludeOnline(e.currentTarget.checked)} mb={8} />
        <Button leftSection={<IconSearch size={16} />} onClick={search} loading={loading} disabled={!range}>
          Search start.gg
        </Button>
      </Group>

      {error && <ErrorNote message={error} onOpenSettings={onOpenSettings} />}

      {!gamesLoading && games.length === 0 && (
        <Text size="sm" c="gold.4">
          You don’t track any games yet. Track some on the Games page and they’ll be searched here.
        </Text>
      )}

      {loading ? (
        <Group py="lg" justify="center" gap="sm">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            Searching start.gg. Big date ranges take a little while.
          </Text>
        </Group>
      ) : result ? (
        <div>
          <Group justify="space-between" mb={6} wrap="nowrap">
            <Text size="sm" fw={600}>
              {list.length === 0
                ? 'Nothing found'
                : `${plural(list.length, 'tournament')}${fresh.length < list.length ? `, ${num(list.length - fresh.length)} already in your database` : ''}`}
            </Text>
            {list.length > 1 && (
              <Group gap="sm">
                <Anchor component="button" type="button" size="xs" onClick={() => setChecked(new Set(fresh.map((t) => t.id)))}>
                  Select new
                </Anchor>
                <Anchor component="button" type="button" size="xs" onClick={() => setChecked(new Set())}>
                  Select none
                </Anchor>
              </Group>
            )}
          </Group>
          <div className="list-box">
            {list.length === 0 ? (
              <EmptyState title="No events in that window">Try a longer date range, a lower entrant minimum, or include online events.</EmptyState>
            ) : (
              <ScrollArea.Autosize mah="40vh" type="auto">
                {list.map((t) => {
                  const done = !t.events.some((e) => !e.alreadyImported);
                  return (
                    <label key={t.id} className="disc-tournament" data-imported={done}>
                      <Checkbox checked={checked.has(t.id)} onChange={(e) => toggle(t.id, e.currentTarget.checked)} aria-label={t.name} mt={2} />
                      <div>
                        <div className="t-date">{dayRange(t.startAt, t.endAt)}</div>
                        <div className="t-sub">{relative(t.startAt)}</div>
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <Group gap={8} wrap="nowrap">
                          <Text size="sm" fw={600} className="truncate">
                            {t.name}
                          </Text>
                          {t.alreadyImported && (
                            <Badge size="xs" color="azure" variant="outline" style={{ flexShrink: 0 }}>
                              {done ? 'Imported' : 'New events'}
                            </Badge>
                          )}
                        </Group>
                        <Text size="xs" c="dimmed" className="truncate">
                          {locationText(t)}
                        </Text>
                        <div className="disc-events">
                          {t.events.map((e) => (
                            <GameChip key={e.id} title={`${e.name} (${e.gameName})${e.alreadyImported ? ', already imported' : ''}`}>
                              <span style={{ opacity: e.alreadyImported ? 0.5 : 1 }}>
                                {abbrById.get(e.gameId) || e.gameName}
                                {e.entrants != null && <span className="n">{num(e.entrants)}</span>}
                              </span>
                            </GameChip>
                          ))}
                        </div>
                      </div>
                      <Text size="xs" c="dimmed" ta="right" className="num">
                        {t.attendees ? `${num(t.attendees)} attendees` : ''}
                      </Text>
                    </label>
                  );
                })}
              </ScrollArea.Autosize>
            )}
          </div>
          <Group justify="space-between" mt="md">
            <Text size="xs" c="dimmed">
              {`Looked through ${plural(result.scannedPages, 'page')} of start.gg results.`}
              {result.hiddenBlocked > 0 &&
                ` ${result.hiddenBlocked === 1 ? '1 event of a blocked game is hidden.' : `${num(result.hiddenBlocked)} events of blocked games are hidden.`}`}
            </Text>
            <Button onClick={run} loading={importing} disabled={!checked.size}>
              {checked.size ? `Import ${plural(checked.size, 'tournament')}` : 'Import'}
            </Button>
          </Group>
        </div>
      ) : (
        !error && (
          <Text size="sm" c="dimmed">
            Search start.gg for events of the games you track. Anything you already have is marked, and blocked games never show up.
          </Text>
        )
      )}
    </Stack>
  );
}

/* ───────────── seed an event ───────────── */

function SeedTab({ initialUrl, focus, onOpenSettings }: { initialUrl: string; focus: boolean; onOpenSettings: () => void }) {
  const [url, setUrl] = useState(initialUrl);
  const [result, setResult] = useState<SeedResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = async (value: string) => {
    const v = value.trim();
    if (!v) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const r = await api.importer.seedEvent(v);
      if (id === seq.current) setResult(r);
    } catch (e) {
      if (id === seq.current) {
        setResult(null);
        setError(message(e));
      }
    } finally {
      if (id === seq.current) setLoading(false);
    }
  };
  useEffect(() => {
    if (initialUrl) void load(initialUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Stack gap="md">
      <Group gap="xs" wrap="nowrap" align="flex-end">
        <TextInput
          style={{ flex: 1 }}
          label="Event link"
          placeholder="https://www.start.gg/tournament/…/event/…"
          value={url}
          onChange={(e) => setUrl(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && load(url)}
          onPaste={(e) => {
            const text = e.clipboardData.getData('text');
            if (/start\.gg\/tournament\/[^/\s]+\/events?\//i.test(text)) setTimeout(() => load(text), 0);
          }}
          leftSection={<IconLink size={15} />}
          data-autofocus={focus || undefined}
        />
        <Button variant="default" onClick={() => load(url)} loading={loading} disabled={!url.trim()}>
          Seed
        </Button>
      </Group>
      {error && <ErrorNote message={error} onOpenSettings={onOpenSettings} />}
      {loading && !result ? (
        <Group py="lg" justify="center" gap="sm">
          <Loader size="sm" />
          <Text size="sm" c="dimmed">
            Fetching entrants from start.gg
          </Text>
        </Group>
      ) : result ? (
        <SeedResults result={result} maxHeight="44vh" />
      ) : (
        !error && (
          <Text size="sm" c="dimmed">
            Paste an event link to order its entrants by world rating. Nothing is imported; it’s a quick way to plan seeds or see who’s coming.
          </Text>
        )
      )}
    </Stack>
  );
}

/* ───────────── modal ───────────── */

/* ───────────── follow an organizer ───────────── */

interface Follow {
  id: number;
  ownerId: number;
  name: string;
  nameFilter: string;
  type: string;
  createdAt: number;
  lastCheckedAt: number | null;
  last: { found: number; imported: string[]; upcoming: Array<{ name: string; slug: string; startAt: number | null }>; at: number } | null;
}
const inv = <T,>(ch: string, ...args: unknown[]) => window.afgc.invoke<T>(ch, ...args);
const TYPES = [
  { value: 'Weekly', label: 'Weekly' },
  { value: 'Monthly', label: 'Monthly' },
  { value: '', label: 'Normal' },
];

function FollowTab({ initialUrl }: { initialUrl: string }) {
  const [link, setLink] = useState(initialUrl);
  const [found, setFound] = useState<{ ownerId: number; name: string; tournament: string; suggestedFilter: string } | null>(null);
  const [filter, setFilter] = useState('');
  const [type, setType] = useState('Weekly');
  const [busy, setBusy] = useState<'' | 'lookup' | 'follow'>('');
  const [error, setError] = useState('');
  const [list, setList] = useState<Follow[]>([]);
  const reload = () => void inv<Follow[]>('organizers:list').then(setList).catch(() => undefined);
  useEffect(reload, []);

  const lookup = async () => {
    setBusy('lookup');
    setError('');
    setFound(null);
    try {
      const r = await inv<{ ownerId: number; name: string; tournament: string; suggestedFilter: string }>('organizers:lookup', link);
      setFound(r);
      setFilter(r.suggestedFilter);
      setType(/weekl|#\s*\d+/i.test(r.tournament) ? 'Weekly' : /monthl/i.test(r.tournament) ? 'Monthly' : 'Weekly');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const follow = async () => {
    setBusy('follow');
    setError('');
    try {
      await inv('organizers:follow', link, filter, type);
      notifyInfo(`Following ${found?.name}. Their tournaments are being imported now (your games only).`);
      setFound(null);
      setLink('');
      reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };
  const patch = async (id: number, p: { nameFilter?: string; type?: string }) => {
    await inv('organizers:update', id, p).catch(() => undefined);
    reload();
  };

  return (
    <div>
      <Text size="sm" c="dimmed" mb="sm" style={{ lineHeight: 1.5 }}>
        Paste any bracket an organizer ran. Every tournament that start.gg account runs is imported — the past ones now, and each new one after it finishes (checked when the app opens and about once a day) — with only the games you track. Weeklies count less in the world rating and don’t put anyone on the world list on their own, but they still help seeding.
      </Text>
      <Group gap="xs" align="flex-end" wrap="nowrap">
        <TextInput
          style={{ flex: 1 }}
          label="A tournament they ran"
          placeholder="start.gg/tournament/tns-blazblue-central-fiction-9-pc"
          value={link}
          onChange={(e) => setLink(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && void lookup()}
        />
        <Button onClick={() => void lookup()} loading={busy === 'lookup'} disabled={!link.trim()}>
          Look up
        </Button>
      </Group>
      {error && (
        <Text size="sm" c="red.4" mt={6}>
          {error}
        </Text>
      )}
      {found && (
        <div style={{ marginTop: 12, padding: 12, border: '1px solid var(--afgc-line-soft)', borderRadius: 8 }}>
          <Text size="sm">
            <b>{found.tournament}</b> is run by <b>{found.name}</b>.
          </Text>
          <Group gap="xs" mt={8} align="flex-end" wrap="nowrap">
            <TextInput
              style={{ flex: 1 }}
              label="Only tournaments named"
              description="All these words in the name. Empty = every tournament they run."
              value={filter}
              onChange={(e) => setFilter(e.currentTarget.value)}
            />
            <div>
              <Text size="sm" fw={500} mb={4}>
                They are
              </Text>
              <SegmentedControl size="sm" data={TYPES} value={type} onChange={setType} />
            </div>
          </Group>
          <Button mt={10} onClick={() => void follow()} loading={busy === 'follow'}>
            Follow {found.name}
          </Button>
        </div>
      )}

      <Text fw={600} size="sm" mt="lg" mb={6}>
        Following
      </Text>
      {list.length === 0 && (
        <Text size="sm" c="dimmed">
          Nobody yet.
        </Text>
      )}
      <Stack gap={8}>
        {list.map((f) => (
          <div key={f.id} style={{ padding: '8px 12px', border: '1px solid var(--afgc-line-soft)', borderRadius: 8 }}>
            <Group justify="space-between" wrap="nowrap">
              <div style={{ minWidth: 0 }}>
                <Text size="sm" fw={600} truncate>
                  {f.name}
                  {f.nameFilter ? <Text span size="sm" c="dimmed"> · “{f.nameFilter}”</Text> : <Text span size="sm" c="dimmed"> · every tournament</Text>}
                </Text>
                <Text size="xs" c="dimmed">
                  {f.lastCheckedAt ? `Checked ${relative(f.lastCheckedAt)}` : 'Not checked yet'}
                  {f.last ? ` · ${f.last.found} with your games${f.last.imported.length ? `, ${f.last.imported.length} imported last time` : ''}` : ''}
                  {f.last?.upcoming.length ? ` · next: ${f.last.upcoming[0].name}${f.last.upcoming[0].startAt ? ` (${new Date(f.last.upcoming[0].startAt * 1000).toLocaleDateString()})` : ''}` : ''}
                </Text>
              </div>
              <Group gap={6} wrap="nowrap">
                <SegmentedControl size="xs" data={TYPES} value={f.type} onChange={(v) => void patch(f.id, { type: v })} />
                <Button size="compact-sm" variant="default" onClick={() => void inv('organizers:check', f.id).then(() => notifyInfo(`Checking ${f.name}…`))}>
                  Check now
                </Button>
                <Button size="compact-sm" variant="subtle" color="red" onClick={() => void inv('organizers:unfollow', f.id).then(reload)}>
                  Unfollow
                </Button>
              </Group>
            </Group>
          </div>
        ))}
      </Stack>
    </div>
  );
}

export function ImportModal({ intent, onClose }: { intent: ImportIntent | null; onClose: () => void }) {
  const app = useApp();
  const opened = !!intent;
  const marker = useRef<HTMLDivElement>(null);
  useEscapeToClose(marker, opened, onClose);
  // Every new request (even while open) gets fresh tabs, prefilled from it.
  const sessionRef = useRef<{ intent: ImportIntent | null; n: number }>({ intent: null, n: 0 });
  if (intent && sessionRef.current.intent !== intent) sessionRef.current = { intent, n: sessionRef.current.n + 1 };
  const session = sessionRef.current.n;
  const startTab: Tab = sessionRef.current.intent?.tab || 'link';
  const [picked, setPicked] = useState<{ session: number; tab: Tab } | null>(null);
  const tab = picked && picked.session === session ? picked.tab : startTab;

  const settings = useQuery(() => (opened ? api.settings.get() : Promise.resolve(null)), [opened], opened ? ['settings'] : []);
  const openSettings = () => {
    onClose();
    app.go('settings');
  };
  const startUrl = sessionRef.current.intent?.url || '';

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={800}
      zIndex={Z_OVER_DRAWER}
      closeOnEscape={false}
      title={
        <Text className="display" fw={650} size="xl">
          Import from start.gg
        </Text>
      }
    >
      <div ref={marker}>
        {settings.data && !settings.data.startggTokenSet && (
          <div style={{ marginBottom: 14 }}>
            <ErrorNote message="Add your start.gg API token in Settings to look things up on start.gg." onOpenSettings={openSettings} />
          </div>
        )}
        <Tabs value={tab} onChange={(v) => v && setPicked({ session, tab: v as Tab })} key={session}>
          <Tabs.List mb="md">
            <Tabs.Tab value="link" leftSection={<IconLink size={15} />}>
              From a link
            </Tabs.Tab>
            <Tabs.Tab value="discover" leftSection={<IconRadar2 size={15} />}>
              Find new events
            </Tabs.Tab>
            <Tabs.Tab value="seed" leftSection={<IconListNumbers size={15} />}>
              Seed an event
            </Tabs.Tab>
            <Tabs.Tab value="follow" leftSection={<IconUserPlus size={15} />}>
              Follow an organizer
            </Tabs.Tab>
          </Tabs.List>
          <Tabs.Panel value="link">
            <LinkTab initialUrl={startTab === 'link' ? startUrl : ''} focus={startTab === 'link'} onDone={onClose} onOpenSettings={openSettings} />
          </Tabs.Panel>
          <Tabs.Panel value="discover">
            <DiscoverTab onDone={onClose} onOpenSettings={openSettings} />
          </Tabs.Panel>
          <Tabs.Panel value="seed">
            <SeedTab initialUrl={startTab === 'seed' ? startUrl : ''} focus={startTab === 'seed'} onOpenSettings={openSettings} />
          </Tabs.Panel>
          <Tabs.Panel value="follow">
            <FollowTab initialUrl={startTab === 'follow' ? startUrl : ''} />
          </Tabs.Panel>
        </Tabs>
      </div>
    </Modal>
  );
}
