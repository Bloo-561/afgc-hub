// src/renderer/pages/Players.tsx
//
// Everyone who shows up in imported events: search, filter by country or
// game, and open a player card. Profiles can be refreshed from start.gg.
import { useEffect, useMemo, useState } from 'react';
import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Loader,
  Menu,
  Pagination,
  SegmentedControl,
  Select,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
  type ComboboxItem,
  type OptionsFilter,
} from '@mantine/core';
import { IconChevronDown, IconPencil, IconRefresh, IconSearch, IconUsers } from '@tabler/icons-react';
import type { PlayerListRow, PlayerQuery } from '../../shared/api';
import { api } from '../lib/api';
import { useDebounced, useJobs, useQuery } from '../lib/hooks';
import { num, plural, relative } from '../lib/format';
import { COUNTRIES } from '../lib/countries';
import { useApp, notifyError } from '../lib/app-context';
import { CountryChip, EmptyState, PageHeader, PlayerName } from '../components/ui';
import { gameShort, notifyNote, profileTime, PROFILES_PER_MINUTE } from './people/helpers';
import '../styles/people.css';

const PAGE_SIZE = 50;
type Sort = NonNullable<PlayerQuery['sort']>;
type RefreshScope = 'stale' | 'ranked' | 'all';

const SORTS: Array<{ value: Sort; label: string }> = [
  { value: 'recent', label: 'Recently active' },
  { value: 'name', label: 'Name' },
  { value: 'events', label: 'Most events' },
];

// Picking a country also finds players whose start.gg country is written
// another way (e.g. "United Kingdom" finds England, Scotland and Wales).
const COUNTRY_OPTIONS = COUNTRIES.map((c) => c.name).sort((a, b) => a.localeCompare(b));

/** Filters and page survive leaving the page for the rest of the session. */
const memory = { search: '', country: null as string | null, gameId: null as string | null, sort: 'recent' as Sort, page: 1, key: '' };

const filterKeyOf = (search: string, country: string | null, gameId: string | null, sort: Sort) => [search.trim(), country ?? '', gameId ?? '', sort].join('\u0000');

const RATE_LINE = `start.gg allows about 70 lookups a minute, so 100 players take under 2 minutes and 1,000 take about ${Math.round(1000 / PROFILES_PER_MINUTE)}.`;

function MenuLine({ title, hint }: { title: string; hint: string }) {
  return (
    <>
      <Text size="sm" component="span" display="block">
        {title}
      </Text>
      <Text size="xs" c="dimmed" component="span" display="block">
        {hint}
      </Text>
    </>
  );
}

function GameChips({ games, first }: { games: string[]; first?: string | null }) {
  if (!games.length) return <Text span size="xs" c="dimmed">–</Text>;
  const ordered = first && games.includes(first) ? [first, ...games.filter((g) => g !== first)] : [...games].sort((a, b) => a.localeCompare(b));
  const shown = ordered.slice(0, 3);
  const rest = ordered.slice(3);
  return (
    <Group gap={4} wrap="nowrap">
      {shown.map((g) => (
        <span key={g} className="game-chip" title={g}>
          {g}
        </span>
      ))}
      {rest.length > 0 && (
        <Tooltip label={rest.join(', ')} multiline maw={280}>
          <span className="game-chip" data-more>
            +{rest.length}
          </span>
        </Tooltip>
      )}
    </Group>
  );
}

function PlayerRow({ r, onOpen, firstGame }: { r: PlayerListRow; onOpen: () => void; firstGame: string | null }) {
  return (
    <tr
      onClick={onOpen}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onOpen();
      }}
    >
      <td style={{ paddingLeft: 18 }}>
        <Group gap={10} wrap="nowrap">
          <CountryChip country={r.country} />
          <div style={{ minWidth: 0 }} className="truncate">
            <PlayerName prefix={r.prefix} gamertag={r.gamertag} />
          </div>
          {r.hasCustom && (
            <Tooltip label="You edited this player’s details">
              <span className="faint" style={{ display: 'inline-flex' }} aria-label="Edited">
                <IconPencil size={13} />
              </span>
            </Tooltip>
          )}
          {r.isCustom && (
            <Tooltip label="Added in the app, not linked to a start.gg account">
              <Badge size="xs" color="gray" variant="outline" style={{ flexShrink: 0 }}>
                Custom
              </Badge>
            </Tooltip>
          )}
        </Group>
      </td>
      <td className="col-twitter">
        {r.twitter ? (
          <Tooltip label="Open on X">
            <UnstyledButton
              className="handle-link truncate"
              onClick={(e) => {
                e.stopPropagation();
                void api.app.openExternal(`https://x.com/${encodeURIComponent(r.twitter.replace(/^@/, ''))}`);
              }}
            >
              @{r.twitter.replace(/^@/, '')}
            </UnstyledButton>
          </Tooltip>
        ) : (
          <Text span size="sm" c="dimmed">
            –
          </Text>
        )}
      </td>
      <td>
        <GameChips games={r.games} first={firstGame} />
      </td>
      <td className="num-col">
        <Text size="sm" className="num">
          {num(r.events)}
        </Text>
      </td>
      <td className="num-col" style={{ paddingRight: 18 }}>
        <Text size="sm" c={!r.lastEventAt || Date.now() / 1000 - r.lastEventAt > 365 * 86400 ? 'dimmed' : undefined}>
          {r.lastEventAt ? relative(r.lastEventAt) : 'no events'}
        </Text>
      </td>
    </tr>
  );
}

export default function Players() {
  const app = useApp();
  const [search, setSearch] = useState<string>(app.params.search ?? memory.search);
  const [country, setCountry] = useState<string | null>(app.params.country ?? memory.country);
  const [gameId, setGameId] = useState<string | null>(app.params.gameId != null ? String(app.params.gameId) : memory.gameId);
  const [sort, setSort] = useState<Sort>(memory.sort);
  const dSearch = useDebounced(search, 300);

  // A page number only applies to the filters it was chosen with.
  const filterKey = filterKeyOf(dSearch, country, gameId, sort);
  const [pageState, setPageState] = useState({ key: memory.key || filterKey, page: memory.page });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (p: number) => {
    setPageState({ key: filterKey, page: p });
    window.scrollTo({ top: 0 });
  };

  // Links from elsewhere in the app (go('players', { gameId })) while already here.
  useEffect(() => {
    const p = app.params;
    if (p.search !== undefined) setSearch(String(p.search));
    if (p.country !== undefined) setCountry(p.country || null);
    if (p.gameId !== undefined) setGameId(p.gameId ? String(p.gameId) : null);
  }, [app.params]);

  useEffect(() => {
    Object.assign(memory, { search, country, gameId, sort, page, key: filterKey });
  }, [search, country, gameId, sort, page, filterKey]);

  const info = useQuery(() => api.app.info(), [], ['players']);
  const settings = useQuery(() => api.settings.get(), [], ['settings']);
  const games = useQuery(() => api.games.list(), [], ['games']);
  const query = useQuery(
    () =>
      api.players.list({
        search: dSearch.trim() || undefined,
        country: country || undefined,
        gameId: gameId ? Number(gameId) : undefined,
        sort,
        page,
        pageSize: PAGE_SIZE,
      }),
    [dSearch, country, gameId, sort, page],
    ['players']
  );

  const tracked = useMemo(
    () => (games.data || []).filter((g) => g.status === 'active' && g.aliasOf == null).sort((a, b) => a.name.localeCompare(b.name)),
    [games.data]
  );
  const gameOptions = useMemo(() => tracked.map((g) => ({ value: String(g.gameId), label: g.name })), [tracked]);
  const abbrById = useMemo(() => new Map(tracked.map((g) => [String(g.gameId), g.abbr.toLowerCase()])), [tracked]);
  const filterGames: OptionsFilter = ({ options, search: s }) => {
    const q = s.trim().toLowerCase();
    if (!q) return options;
    return (options as ComboboxItem[]).filter((o) => o.label.toLowerCase().includes(q) || (abbrById.get(o.value) || '').includes(q));
  };
  const selectedGame = tracked.find((g) => String(g.gameId) === gameId) || null;
  // An extra start.gg listing filters as the game it counts as; a game that is no longer tracked drops the filter.
  useEffect(() => {
    if (!gameId || !games.data || selectedGame) return;
    const g = games.data.find((x) => String(x.gameId) === gameId);
    setGameId(g?.aliasOf != null && g.status === 'active' ? String(g.aliasOf) : null);
  }, [gameId, games.data, selectedGame]);

  /* ── refreshing profiles from start.gg ── */
  const jobs = useJobs();
  const [watch, setWatch] = useState<{ id: string; toldQueued: boolean } | null>(null);
  const running = jobs.find((j) => j.kind === 'profiles' && (j.status === 'running' || j.status === 'queued'));
  // Once the job knows how many profiles it has, say how long it will take.
  useEffect(() => {
    if (!watch) return;
    const j = jobs.find((x) => x.id === watch.id);
    if (!j) return;
    if (j.status === 'queued' && !watch.toldQueued) {
      notifyNote('It starts as soon as the current start.gg task finishes.', 'Refresh queued');
      setWatch({ ...watch, toldQueued: true });
    } else if (j.status === 'running' && j.total > 0) {
      notifyNote(`${plural(j.total, 'profile')} to refresh, ${profileTime(j.total)}. Progress is in Tasks.`, 'Refreshing player profiles');
      setWatch(null);
    } else if (j.status !== 'running' && j.status !== 'queued') {
      setWatch(null);
    }
  }, [jobs, watch]);

  const everyone = info.data?.counts.players ?? 0;

  const startRefresh = async (scope: RefreshScope) => {
    if (settings.data && !settings.data.startggTokenSet) {
      const { confirmed } = await app.confirm({
        title: 'Add your start.gg token first',
        message: 'Refreshing profiles reads from start.gg, so it needs your API token. You can add it in Settings.',
        confirmLabel: 'Open Settings',
      });
      if (confirmed) app.go('settings');
      return;
    }
    const what =
      scope === 'stale'
        ? 'ranked players who haven’t been refreshed in the last month'
        : scope === 'ranked'
          ? 'every ranked player (10 or more sets in the last two years)'
          : `everyone in your database with a start.gg account (up to ${num(everyone)} players)`;
    const time = scope === 'all' ? `At start.gg’s limit that’s ${profileTime(everyone)}.` : RATE_LINE;
    const { confirmed } = await app.confirm({
      title: scope === 'all' ? 'Refresh every player?' : 'Refresh player profiles?',
      message: (
        <>
          <p style={{ margin: '0 0 10px' }}>
            Pulls the current tag, sponsor, country, pronouns and Twitter handle from start.gg for {what}. Anything you edited by hand stays as you set it.
          </p>
          <p style={{ margin: 0, color: 'var(--afgc-dim)' }}>
            {time} It runs in the background and you can stop it from Tasks.
          </p>
        </>
      ),
      confirmLabel: 'Start refresh',
    });
    if (!confirmed) return;
    try {
      const { jobId } = await api.players.refreshMany(scope);
      setWatch({ id: jobId, toldQueued: false });
    } catch (e) {
      notifyError(e);
    }
  };

  const data = query.data;
  const rows = data?.rows || [];
  const filtersOn = !!(dSearch.trim() || country || gameId);
  const firstGameLabel = selectedGame ? gameShort(selectedGame) : null;
  const clearFilters = () => {
    setSearch('');
    setCountry(null);
    setGameId(null);
  };

  return (
    <>
      <PageHeader
        title="Players"
        subtitle={info.data ? `${plural(everyone, 'player')} from your imported events` : undefined}
        actions={
          <Group gap={0} wrap="nowrap">
            <Button
              variant="default"
              leftSection={running ? <Loader size={14} /> : <IconRefresh size={16} />}
              onClick={() => startRefresh('stale')}
              disabled={!!running}
              style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }}
            >
              {running ? 'Refreshing profiles' : 'Refresh ranked profiles'}
            </Button>
            <Menu position="bottom-end" width={330} disabled={!!running}>
              <Menu.Target>
                <ActionIcon
                  variant="default"
                  size={36}
                  aria-label="More ways to refresh"
                  disabled={!!running}
                  style={{ borderTopLeftRadius: 0, borderBottomLeftRadius: 0, borderLeftWidth: 0 }}
                >
                  <IconChevronDown size={16} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Refresh from start.gg</Menu.Label>
                <Menu.Item onClick={() => startRefresh('stale')}>
                  <MenuLine title="Ranked players not refreshed this month" hint="Usually the quickest" />
                </Menu.Item>
                <Menu.Item onClick={() => startRefresh('ranked')}>
                  <MenuLine title="Every ranked player" hint="10 or more sets in the last two years" />
                </Menu.Item>
                <Menu.Item onClick={() => startRefresh('all')}>
                  <MenuLine
                    title="Everyone in your database"
                    hint={everyone ? `Up to ${plural(everyone, 'player')}, ${profileTime(everyone)}` : 'Every player you have imported'}
                  />
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        }
      />

      <Group gap="sm" mb="sm" wrap="wrap" align="center">
        <TextInput
          placeholder="Find a player or sponsor"
          leftSection={<IconSearch size={15} />}
          value={search}
          onChange={(e) => setSearch(e.currentTarget.value)}
          w={240}
          aria-label="Find a player"
        />
        <Select
          placeholder="Any country"
          data={COUNTRY_OPTIONS}
          value={country}
          onChange={setCountry}
          searchable
          clearable
          nothingFoundMessage="No country by that name"
          w={190}
          aria-label="Country"
        />
        <Select
          placeholder="Any game"
          data={gameOptions}
          value={gameId}
          onChange={setGameId}
          filter={filterGames}
          searchable
          clearable
          nothingFoundMessage="No tracked game by that name"
          w={260}
          aria-label="Game"
          comboboxProps={{ width: 320, position: 'bottom-start' }}
        />
        <SegmentedControl size="sm" value={sort} onChange={(v) => setSort(v as Sort)} data={SORTS} aria-label="Sort players" />
        {filtersOn && (
          <Button variant="subtle" color="gray" size="compact-sm" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
      </Group>

      <div className="panel" style={{ overflow: 'hidden' }}>
        {query.error && !data ? (
          <EmptyState title="Couldn’t load players">{query.error}</EmptyState>
        ) : !data ? (
          <Group p="xl" justify="center">
            <Loader />
          </Group>
        ) : rows.length === 0 ? (
          filtersOn ? (
            <EmptyState
              icon={<IconSearch size={36} />}
              title="Nobody matches"
              action={
                <Button variant="default" onClick={clearFilters}>
                  Clear filters
                </Button>
              }
            >
              Try another spelling, or widen the country and game filters.
            </EmptyState>
          ) : (
            <EmptyState
              icon={<IconUsers size={40} />}
              title="No players yet"
              action={<Button onClick={() => app.openImport({ tab: 'link' })}>Import a tournament</Button>}
            >
              Players appear here as soon as you import tournaments from start.gg.
            </EmptyState>
          )
        ) : (
          <table className="rank-table people-table" style={{ opacity: query.loading ? 0.6 : 1, transition: 'opacity 120ms' }}>
            <thead>
              <tr>
                <th style={{ paddingLeft: 18 }}>Player</th>
                <th className="col-twitter" style={{ width: 190 }}>
                  Twitter
                </th>
                <th style={{ width: 260 }}>Games</th>
                <th className="num-col" style={{ width: 80 }}>
                  Events
                </th>
                <th className="num-col" style={{ width: 140, paddingRight: 18 }}>
                  Last event
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <PlayerRow
                  key={r.discriminator}
                  r={r}
                  firstGame={firstGameLabel}
                  onOpen={() => app.openPlayer(r.discriminator, gameId ? Number(gameId) : undefined)}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>

      {data && data.total > 0 && (
        <Group justify="space-between" mt="md">
          <Text size="sm" c="dimmed">
            {data.total > PAGE_SIZE
              ? `${num((page - 1) * PAGE_SIZE + 1)}–${num(Math.min(page * PAGE_SIZE, data.total))} of ${num(data.total)}`
              : plural(data.total, filtersOn ? 'match' : 'player', filtersOn ? 'matches' : 'players')}
          </Text>
          {data.total > PAGE_SIZE && <Pagination total={Math.ceil(data.total / PAGE_SIZE)} value={page} onChange={setPage} size="sm" />}
        </Group>
      )}
    </>
  );
}
