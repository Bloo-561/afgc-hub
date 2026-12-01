// src/renderer/pages/Tournaments.tsx
//
// Every tournament in the database, grouped by month. Click one for details.
import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { ActionIcon, Badge, Button, Group, Loader, SegmentedControl, Select, Tabs, Text, TextInput, Tooltip } from '@mantine/core';
import { IconCalendarEvent, IconCircleCheck, IconLink, IconRadar2, IconRefresh, IconSearch, IconX } from '@tabler/icons-react';
import type { TournamentCard, TournamentQuery } from '../../shared/api';
import { api } from '../lib/api';
import { useDebounced, useQuery } from '../lib/hooks';
import { num, plural, relative } from '../lib/format';
import { notifyError, notifyInfo, useApp } from '../lib/app-context';
import { EmptyState, PageHeader, StatusBadge } from '../components/ui';
import { GameChip, dayRange, gameOptions, locationText, useTrackedGames, weekdays } from './tournaments/shared';
import { SideBrackets } from './tournaments/SideBrackets';
import '../styles/tournaments.css';

type Status = NonNullable<TournamentQuery['status']>;
const STATUSES: Status[] = ['all', 'upcoming', 'live', 'needs-results', 'complete', 'custom'];
const STATUS_LABEL: Record<Status, string> = {
  all: 'All',
  upcoming: 'Upcoming',
  live: 'Live',
  'needs-results': 'Needs results',
  complete: 'Final',
  custom: 'Custom',
};
const PAGE = 150;

interface Filters {
  status: Status;
  region: string | null;
  gameId: string | null;
  year: string | null;
  search: string;
}

// Filters survive leaving the page and coming back during a session.
let rememberedView: 'list' | 'sides' = 'list';
let remembered: Filters = { status: 'all', region: null, gameId: null, year: null, search: '' };

function initialFilters(params: Record<string, any>): Filters {
  const fromParams: Partial<Filters> = {};
  if (params.status && STATUSES.includes(params.status)) fromParams.status = params.status;
  if (params.region) fromParams.region = String(params.region);
  if (params.gameId) fromParams.gameId = String(params.gameId);
  if (params.year) fromParams.year = String(params.year);
  if (typeof params.search === 'string') fromParams.search = params.search;
  // Arriving with a specific view in mind starts from a clean slate.
  return Object.keys(fromParams).length ? { status: 'all', region: null, gameId: null, year: null, search: '', ...fromParams } : remembered;
}

/* ───────────── one row ───────────── */

/** Under the date: how far off it is when that matters, else the weekdays. */
function whenLine(t: TournamentCard): string {
  if (t.status === 'upcoming') return relative(t.startAt);
  if (t.status === 'needs-results') return relative(t.endAt || t.startAt);
  return weekdays(t.startAt, t.endAt);
}

function Row({ t, highlight }: { t: TournamentCard; highlight: string | null }) {
  const app = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const canRefresh = !t.finalized && !t.isCustom;
  const open = () => app.openTournament(t.tournamentId);
  const refresh = async (e: MouseEvent) => {
    e.stopPropagation();
    setRefreshing(true);
    try {
      await api.importer.refreshTournament(t.tournamentId);
      notifyInfo('Pulling the latest from start.gg in the background. Progress is in Tasks.', `Refreshing ${t.name}`);
    } catch (err) {
      notifyError(err);
    } finally {
      setRefreshing(false);
    }
  };
  // The game being filtered on leads, so it is visible even on big multi-game events.
  const games = highlight && t.games.includes(highlight) ? [highlight, ...t.games.filter((g) => g !== highlight)] : t.games;
  // One line of chips: up to four, or three and a "+N".
  const shownGames = games.length > 4 ? games.slice(0, 3) : games;
  return (
    <div
      className="t-row"
      role="button"
      tabIndex={0}
      data-status={t.status}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      }}
    >
      <div>
        <div className="t-date">{dayRange(t.startAt, t.endAt)}</div>
        <div className="t-sub">{whenLine(t)}</div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div className="t-name">
          <span className="truncate">{t.name}</span>
          {t.isCustom && (
            <Badge size="xs" color="gray" variant="outline" style={{ flexShrink: 0 }}>
              Custom
            </Badge>
          )}
        </div>
        <div className="t-sub truncate">{locationText(t)}</div>
      </div>
      <div className="t-games">
        {shownGames.map((g) => (
          <GameChip key={g} title={g} tone={g === highlight ? 'azure' : undefined}>
            {g}
          </GameChip>
        ))}
        {games.length > shownGames.length && (
          <Tooltip label={games.slice(shownGames.length).join(', ')} multiline w={240}>
            <span className="t-game">+{games.length - shownGames.length}</span>
          </Tooltip>
        )}
      </div>
      <div className="t-entrants">
        {t.attendees ? (
          <>
            <b>{num(t.attendees)}</b> entrants
          </>
        ) : (
          <span className="faint">–</span>
        )}
      </div>
      <div>{t.status === 'complete' ? <Text size="xs" c="dimmed">Final</Text> : <StatusBadge status={t.status} />}</div>
      <div className="t-row-action">
        {canRefresh && (
          <Tooltip label="Refresh from start.gg">
            <ActionIcon variant="subtle" color="gray" onClick={refresh} loading={refreshing} aria-label={`Refresh ${t.name}`}>
              <IconRefresh size={16} />
            </ActionIcon>
          </Tooltip>
        )}
      </div>
    </div>
  );
}

/* ───────────── page ───────────── */

function monthKey(ts: number | null): { key: string; label: string } {
  if (!ts) return { key: 'tba', label: 'Date TBA' };
  const d = new Date(ts * 1000);
  return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, label: d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) };
}

export default function Tournaments() {
  const app = useApp();
  const [f, setF] = useState<Filters>(() => initialFilters(app.params));
  const [limit, setLimit] = useState(PAGE);
  const [view, setView] = useState<'list' | 'sides'>(() => rememberedView);
  useEffect(() => {
    rememberedView = view;
  }, [view]);
  const set = (patch: Partial<Filters>) => setF((cur) => ({ ...cur, ...patch }));
  const dSearch = useDebounced(f.search, 200);

  useEffect(() => {
    remembered = f;
  }, [f]);
  useEffect(() => setLimit(PAGE), [f.status, f.region, f.gameId, f.year, dSearch]);

  const list = useQuery(
    () =>
      api.tournaments.list({
        status: f.status,
        region: f.region || undefined,
        gameId: f.gameId ? Number(f.gameId) : undefined,
        year: f.year ? Number(f.year) : undefined,
        search: dSearch.trim() || undefined,
      }),
    [f.status, f.region, f.gameId, f.year, dSearch],
    ['tournaments', 'games']
  );
  const { games } = useTrackedGames();
  const filterGame = f.gameId ? games.find((g) => String(g.gameId) === f.gameId) : null;
  const highlight = filterGame ? filterGame.abbr || filterGame.name : null;

  const data = list.data;
  const counts = data?.counts || {};
  const needs = counts['needs-results'] || 0;

  const groups = useMemo(() => {
    const rows = [...(data?.rows || [])];
    const asc = f.status === 'upcoming' || f.status === 'live';
    rows.sort((a, b) => {
      if (!a.startAt || !b.startAt) return (a.startAt ? 0 : 1) - (b.startAt ? 0 : 1);
      return asc ? a.startAt - b.startAt : b.startAt - a.startAt;
    });
    const out: Array<{ key: string; label: string; rows: TournamentCard[] }> = [];
    let left = limit;
    for (const t of rows) {
      if (left-- <= 0) break;
      const m = monthKey(t.startAt);
      const last = out[out.length - 1];
      if (last && last.key === m.key) last.rows.push(t);
      else out.push({ ...m, rows: [t] });
    }
    return { out, total: rows.length };
  }, [data, f.status, limit]);

  // Month headings show the month's full count, even when only part is rendered.
  const monthTotals = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of data?.rows || []) {
      const k = monthKey(t.startAt).key;
      m.set(k, (m.get(k) || 0) + 1);
    }
    return m;
  }, [data]);

  const updateResults = async () => {
    try {
      await api.importer.updateUnfinished();
      notifyInfo('Pulling the latest results from start.gg in the background. Progress is in Tasks.', 'Updating results');
    } catch (e) {
      notifyError(e);
    }
  };

  const statusData = STATUSES.filter((s) => s === f.status || !['live', 'custom'].includes(s) || (counts[s] || 0) > 0).map((s) => ({
    value: s,
    label: (
      <span className="seg-label">
        {STATUS_LABEL[s]}
        {data && (
          <span className="seg-count" data-alert={s === 'needs-results' && (counts[s] || 0) > 0}>
            {num(counts[s] || 0)}
          </span>
        )}
      </span>
    ),
  }));

  const regionCount = new Map((data?.regions || []).map((r) => [r.region, r.count]));
  const regionOptions = (data?.regions || []).map((r) => ({ value: r.region, label: r.region }));
  if (f.region && !regionCount.has(f.region)) regionOptions.push({ value: f.region, label: f.region });
  const yearOptions = (data?.years || []).map((y) => ({ value: String(y), label: String(y) }));
  const gameOpts = gameOptions(games);
  const filtered = !!(f.region || f.gameId || f.year || f.search.trim());
  const clear = () => set({ region: null, gameId: null, year: null, search: '' });

  const subtitle = data ? (
    <>
      {plural(counts.all || 0, 'tournament')}
      {needs > 0 && (
        <>
          {', '}
          <Text span c="gold.4" size="sm">
            {needs === 1 ? '1 needs results' : `${num(needs)} need results`}
          </Text>
        </>
      )}
    </>
  ) : undefined;

  const empty = () => {
    if (!counts.all)
      return (
        <EmptyState
          icon={<IconCalendarEvent size={40} />}
          title="No tournaments yet"
          action={
            <Group gap="xs">
              <Button leftSection={<IconRadar2 size={16} />} onClick={() => app.openImport({ tab: 'discover' })}>
                Find new events
              </Button>
              <Button variant="default" leftSection={<IconLink size={16} />} onClick={() => app.openImport({ tab: 'link' })}>
                Import from a link
              </Button>
            </Group>
          }
        >
          Find events for the games you track on start.gg, or paste a tournament link.
        </EmptyState>
      );
    if (filtered)
      return (
        <EmptyState
          title="Nothing matches these filters"
          action={
            <Button variant="default" onClick={clear}>
              Clear filters
            </Button>
          }
        >
          Try another region, game or year, or a shorter search.
        </EmptyState>
      );
    switch (f.status) {
      case 'upcoming':
        return (
          <EmptyState
            icon={<IconCalendarEvent size={40} />}
            title="Nothing coming up"
            action={
              <Button leftSection={<IconRadar2 size={16} />} onClick={() => app.openImport({ tab: 'discover' })}>
                Find new events
              </Button>
            }
          >
            Find upcoming events for the games you track and add them in one go.
          </EmptyState>
        );
      case 'live':
        return <EmptyState title="Nothing live right now">Tournaments show up here while they are running.</EmptyState>;
      case 'needs-results':
        return (
          <EmptyState icon={<IconCircleCheck size={40} color="var(--afgc-mint)" />} title="All caught up">
            Every tournament that has ended has its final results.
          </EmptyState>
        );
      case 'custom':
        return <EmptyState title="No custom tournaments">Tournaments you enter by hand show up here.</EmptyState>;
      default:
        return <EmptyState title="Nothing here yet" />;
    }
  };

  return (
    <>
      <PageHeader
        title="Tournaments"
        subtitle={subtitle}
        actions={
          <>
            <Button variant="default" leftSection={<IconRadar2 size={16} />} onClick={() => app.openImport({ tab: 'discover' })}>
              Find new events
            </Button>
            <Button variant={needs > 0 ? 'filled' : 'default'} leftSection={<IconRefresh size={16} />} onClick={updateResults}>
              Update results
            </Button>
          </>
        }
      >
        <Tabs value={view} onChange={(v) => v && setView(v as 'list' | 'sides')}>
          <Tabs.List>
            <Tabs.Tab value="list">All tournaments</Tabs.Tab>
            <Tabs.Tab value="sides">Side brackets</Tabs.Tab>
          </Tabs.List>
        </Tabs>
      </PageHeader>

      {view === 'sides' ? (
        <SideBrackets />
      ) : (
      <>

      <Group justify="space-between" mb="sm" wrap="wrap" gap="sm" align="center">
        <SegmentedControl size="sm" value={f.status} onChange={(v) => set({ status: v as Status })} data={statusData} />
        <Group gap="xs" wrap="wrap">
          <Select
            placeholder="Any region"
            data={regionOptions}
            value={f.region}
            onChange={(v) => set({ region: v })}
            clearable
            w={170}
            renderOption={({ option }) => (
              <Group justify="space-between" wrap="nowrap" w="100%" gap="sm">
                <span>{option.label}</span>
                <Text size="xs" c="dimmed" className="num">
                  {num(regionCount.get(option.value) || 0)}
                </Text>
              </Group>
            )}
          />
          <Select
            placeholder="Any game"
            data={gameOpts}
            value={f.gameId}
            onChange={(v) => set({ gameId: v })}
            searchable
            clearable
            nothingFoundMessage="No tracked game by that name"
            w={210}
            maxDropdownHeight={320}
            selectFirstOptionOnChange
            comboboxProps={{ width: 340, position: 'bottom-start' }}
          />
          <Select placeholder="Any year" data={yearOptions} value={f.year} onChange={(v) => set({ year: v })} clearable w={118} />
          <TextInput
            placeholder="Find a tournament or city"
            leftSection={<IconSearch size={15} />}
            value={f.search}
            onChange={(e) => set({ search: e.currentTarget.value })}
            w={230}
            rightSection={
              f.search ? (
                <ActionIcon variant="subtle" color="gray" size="sm" onClick={() => set({ search: '' })} aria-label="Clear search">
                  <IconX size={14} />
                </ActionIcon>
              ) : null
            }
          />
          {filtered && (
            <Button variant="subtle" color="gray" size="sm" onClick={clear}>
              Clear
            </Button>
          )}
        </Group>
      </Group>

      {f.status === 'needs-results' && needs > 0 && (
        <div className="t-hint">
          <Text size="sm">
            These have ended but aren’t final here yet. Update results pulls the latest standings and sets from start.gg for all of them.
          </Text>
        </div>
      )}

      <div className="panel t-list">
        {list.error ? (
          <EmptyState title="Couldn’t load tournaments">{list.error}</EmptyState>
        ) : !data ? (
          <Group p="xl" justify="center">
            <Loader />
          </Group>
        ) : groups.total === 0 ? (
          empty()
        ) : (
          groups.out.map((g) => (
            <div key={g.key} className="t-month-group">
              <div className="t-month">
                <span className="t-month-name">{g.label}</span>
                <span className="t-month-count">{plural(monthTotals.get(g.key) || g.rows.length, 'tournament')}</span>
              </div>
              {g.rows.map((t) => (
                <Row key={t.tournamentId} t={t} highlight={highlight} />
              ))}
            </div>
          ))
        )}
      </div>

      {data && groups.total > limit && (
        <Group justify="center" mt="md">
          <Button variant="default" onClick={() => setLimit((l) => l + PAGE)}>
            Show {num(Math.min(PAGE, groups.total - limit))} more
          </Button>
          <Text size="xs" c="dimmed">
            {num(limit)} of {num(groups.total)} shown
          </Text>
        </Group>
      )}
      </>
      )}
    </>
  );
}
