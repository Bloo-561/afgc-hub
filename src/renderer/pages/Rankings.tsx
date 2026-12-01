// src/renderer/pages/Rankings.tsx
import { useEffect, useMemo, useState } from 'react';
import {
  ActionIcon,
  Button,
  Group,
  HoverCard,
  Loader,
  NumberInput,
  Pagination,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { IconDownload, IconInfoCircle, IconRefresh, IconSearch, IconChartBar } from '@tabler/icons-react';
import type { RankingRow, RatedGame } from '../../shared/api';
import { api } from '../lib/api';
import { useDebounced, useQuery } from '../lib/hooks';
import { num, pct, relative, plural } from '../lib/format';
import { REGIONS, REGION_SHORT, findCountry } from '../lib/countries';
import { useApp, notifyError, notifyInfo } from '../lib/app-context';
import { CountryChip, EmptyState, HealthBar, PageHeader, PlayerName, RankNumeral, Trend } from '../components/ui';

const PAGE_SIZE = 50;
const ACTIVITY = [
  { value: '180', label: 'Last 6 months' },
  { value: '365', label: 'Last 12 months' },
  { value: '730', label: 'Last 2 years' },
  { value: '0', label: 'All time' },
];

/** The preset windows, plus the one from Settings when it is not a preset. */
function activityOptions(current: string) {
  if (ACTIVITY.some((a) => a.value === current)) return ACTIVITY;
  const days = Number(current);
  return [...ACTIVITY.slice(0, -1), { value: current, label: `Last ${days} days` }, ACTIVITY[ACTIVITY.length - 1]].sort(
    (a, b) => (Number(a.value) || 1e9) - (Number(b.value) || 1e9)
  );
}

function GameSwitcher({ games, value, onChange }: { games: RatedGame[]; value: number | null; onChange: (id: number) => void }) {
  return (
    <ScrollArea type="hover" scrollbarSize={6} offsetScrollbars>
      <Group gap={6} wrap="nowrap" pb={6}>
        {games.map((g) => {
          const active = g.gameId === value;
          return (
            <UnstyledButton
              key={g.gameId}
              onClick={() => onChange(g.gameId)}
              px={12}
              py={7}
              style={{
                borderRadius: 6,
                border: `1px solid ${active ? 'var(--afgc-burst)' : 'var(--afgc-line)'}`,
                background: active ? 'rgba(255,79,121,0.12)' : 'var(--afgc-panel)',
                flexShrink: 0,
                maxWidth: 220,
              }}
            >
              <Text className="display truncate" fw={650} size="sm" c={active ? 'white' : undefined}>
                {g.abbr || g.name}
              </Text>
              <Text size="xs" c="dimmed" className="num">
                {num(g.activePlayers)} ranked
              </Text>
            </UnstyledButton>
          );
        })}
      </Group>
    </ScrollArea>
  );
}

function HowItWorks({ halfLife, k }: { halfLife: number; k: number }) {
  return (
    <HoverCard width={420} shadow="md" position="bottom-end" openDelay={150}>
      <HoverCard.Target>
        <ActionIcon variant="subtle" color="gray" aria-label="How rankings work">
          <IconInfoCircle size={18} />
        </ActionIcon>
      </HoverCard.Target>
      <HoverCard.Dropdown>
        <Stack gap={8}>
          <Text fw={650} className="display">
            How the world ranking works
          </Text>
          <Text size="sm">
            Every set ever imported is fitted at once, so one result abroad re-calibrates a whole regional scene. A scene that rarely travels
            can no longer float to the top on local wins.
          </Text>
          <Text size="sm">
            Recent sets matter most: a set from {Math.round(halfLife / 30)} months ago counts half. Bigger offline events count a little more,
            online ones a little less, and DQs never count.
          </Text>
          <Text size="sm">
            Players are ordered by their proven score, which is their rating minus {k}× its uncertainty. The hatched part of each bar is the
            uncertainty, and it shrinks as a player competes against more people.
          </Text>
          <Text size="xs" c="dimmed">
            Tested on this app’s own data from 2024 on: predicts 75% of set winners before they happen, against 71% for the old ranking.
          </Text>
        </Stack>
      </HoverCard.Dropdown>
    </HoverCard>
  );
}

function toCsv(rows: RankingRow[], gameName: string) {
  const esc = (v: unknown) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Rank', 'Prefix', 'Player', 'Country', 'Region', 'Score', 'Rating', 'Uncertainty', 'Wins', 'Losses', 'Events', 'Last event', 'start.gg id'];
  const lines = rows.map((r) =>
    [
      r.worldRank,
      r.prefix,
      r.gamertag,
      findCountry(r.country)?.name || r.country,
      r.region || '',
      Math.round(r.score),
      Math.round(r.rating),
      Math.round(r.rd),
      r.wins,
      r.losses,
      r.events,
      r.lastEventAt ? new Date(r.lastEventAt * 1000).toISOString().slice(0, 10) : '',
      r.discriminator,
    ]
      .map(esc)
      .join(',')
  );
  return '﻿' + [`# ${gameName} world ranking, ${new Date().toISOString().slice(0, 10)}`, head.join(','), ...lines].join('\n');
}

export default function Rankings() {
  const app = useApp();
  const games = useQuery(() => api.rankings.games(), [], ['rankings', 'games']);
  const settings = useQuery(() => api.settings.get(), []);
  const status = useQuery(() => api.rankings.status(), [], ['rankings']);
  const [gameId, setGameId] = useState<number | null>(null);
  const [region, setRegion] = useState('all');
  const [country, setCountry] = useState<string | null>(null);
  const [activeDays, setActiveDays] = useState<string>('365');
  const [minSets, setMinSets] = useState<number>(10);
  const [search, setSearch] = useState('');
  const [showUnranked, setShowUnranked] = useState(false);
  const [page, setPage] = useState(1);
  const dSearch = useDebounced(search, 200);

  // Pick the game: the one opened last time, else the most active.
  useEffect(() => {
    if (gameId || !games.data?.length || !settings.data) return;
    const preferred = app.params.gameId || settings.data.lastRankingGameId;
    const pick = games.data.find((g) => g.gameId === preferred) || games.data[0];
    setGameId(pick.gameId);
    setActiveDays(String(settings.data.rankingActiveDays));
    setMinSets(settings.data.rankingMinSets);
  }, [games.data, settings.data, gameId, app.params.gameId]);

  useEffect(() => setPage(1), [gameId, region, country, activeDays, minSets, dSearch, showUnranked]);

  const query = useQuery(
    () =>
      gameId
        ? api.rankings.list({
            gameId,
            region: region === 'all' ? undefined : region,
            country: country || undefined,
            search: dSearch || undefined,
            activeDays: Number(activeDays),
            minSets,
            includeUnranked: showUnranked,
            page,
            pageSize: PAGE_SIZE,
          })
        : Promise.resolve(null),
    [gameId, region, country, activeDays, minSets, dSearch, showUnranked, page],
    ['rankings', 'players']
  );

  const selectGame = (id: number) => {
    setGameId(id);
    setCountry(null);
    void api.settings.update({ lastRankingGameId: id });
  };

  const game = games.data?.find((g) => g.gameId === gameId);
  const data = query.data;
  const rows = data?.rows || [];
  const topRating = useMemo(() => Math.max(1600, ...rows.map((r) => r.rating), 0), [rows]);
  const floor = 1500;

  const rebuild = async () => {
    try {
      await api.rankings.recompute(gameId || undefined);
      notifyInfo('Rebuilding in the background.', game ? `Rankings for ${game.name}` : 'Rankings');
    } catch (e) {
      notifyError(e);
    }
  };

  const exportCsv = async () => {
    if (!gameId || !game) return;
    try {
      const all = await api.rankings.list({
        gameId,
        region: region === 'all' ? undefined : region,
        country: country || undefined,
        activeDays: Number(activeDays),
        minSets,
        pageSize: 500,
      });
      const file = await api.app.saveTextFile(`${(game.abbr || game.name).replace(/[^a-z0-9]+/gi, '_')}_rankings.csv`, toCsv(all.rows, game.name), [
        { name: 'CSV', extensions: ['csv'] },
      ]);
      if (file) notifyInfo(`Saved ${all.rows.length} players`, 'Exported');
    } catch (e) {
      notifyError(e);
    }
  };

  const regionCounts = data?.regionCounts || {};
  const regionOptions = [
    { value: 'all', label: `World` },
    ...REGIONS.filter((r) => regionCounts[r]).map((r) => ({ value: r, label: `${REGION_SHORT[r] || r} ${num(regionCounts[r])}` })),
  ];
  const countryOptions = (data?.countries || []).map((c) => ({ value: c, label: findCountry(c)?.name || c }));

  if (games.loading && !games.data) return <Loader />;
  if (!games.data?.length) {
    return (
      <>
        <PageHeader title="World rankings" />
        <EmptyState
          icon={<IconChartBar size={40} />}
          title={status.data?.needsRebuild ? 'Rankings are being built' : 'No rankings yet'}
          action={
            <Button leftSection={<IconRefresh size={16} />} onClick={rebuild}>
              Build rankings
            </Button>
          }
        >
          Rankings come from the sets of tournaments you import. If you just upgraded, the first build is already running in the Tasks tray.
        </EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="World rankings"
        subtitle={
          data ? (
            <>
              {plural(data.eligibleTotal, 'ranked player')} in {game?.name}, updated {relative(data.computedAt)}
            </>
          ) : (
            game?.name
          )
        }
        actions={
          <>
            <HowItWorks halfLife={data?.params.halfLifeDays || 600} k={data?.params.conservativeK || 2} />
            <Button variant="default" leftSection={<IconDownload size={16} />} onClick={exportCsv}>
              Export CSV
            </Button>
            <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={rebuild}>
              Rebuild
            </Button>
          </>
        }
      >
        <GameSwitcher games={games.data} value={gameId} onChange={selectGame} />
      </PageHeader>

      <Group gap="sm" mb="sm" wrap="wrap" align="flex-end">
        <SegmentedControl size="sm" value={region} onChange={(v) => setRegion(v)} data={regionOptions} />
        <Select
          placeholder="Any country"
          data={countryOptions}
          value={country}
          onChange={setCountry}
          searchable
          clearable
          w={190}
          comboboxProps={{ withinPortal: true }}
        />
        <Select data={activityOptions(activeDays)} value={activeDays} onChange={(v) => v && setActiveDays(v)} w={160} allowDeselect={false} />
        <Tooltip label="Players need at least this many sets to be ranked">
          <NumberInput value={minSets} onChange={(v) => setMinSets(Number(v) || 0)} min={0} max={200} w={110} leftSection={<Text size="xs" c="dimmed" pl={4}>sets</Text>} leftSectionWidth={44} />
        </Tooltip>
        <TextInput placeholder="Find a player" leftSection={<IconSearch size={15} />} value={search} onChange={(e) => setSearch(e.currentTarget.value)} w={200} />
        <Switch label="Show unranked" checked={showUnranked} onChange={(e) => setShowUnranked(e.currentTarget.checked)} mb={8} />
      </Group>

      <div className="panel" style={{ overflow: 'hidden' }}>
        {query.error ? (
          <EmptyState title="Couldn’t load rankings">{query.error}</EmptyState>
        ) : !data ? (
          <Group p="xl" justify="center">
            <Loader />
          </Group>
        ) : rows.length === 0 ? (
          <EmptyState title="Nobody matches these filters">Try a wider activity window, a lower minimum or another region.</EmptyState>
        ) : (
          <table className="rank-table">
            <thead>
              <tr>
                <th style={{ width: 64, paddingLeft: 18 }}>Rank</th>
                <th style={{ width: 44 }}>
                  <Tooltip label="Change since last month">
                    <span>Trend</span>
                  </Tooltip>
                </th>
                <th>Player</th>
                <th style={{ width: 240 }}>
                  <Tooltip label="Proven score (solid) and uncertainty (hatched)">
                    <span>Score</span>
                  </Tooltip>
                </th>
                <th className="num-col" style={{ width: 92 }}>
                  Rating
                </th>
                <th className="num-col" style={{ width: 110 }}>
                  Record
                </th>
                <th className="num-col" style={{ width: 80 }}>
                  <Tooltip label="Events in the last 12 months">
                    <span>Events</span>
                  </Tooltip>
                </th>
                <th className="num-col" style={{ width: 120, paddingRight: 18 }}>
                  Last played
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const shownRank = region !== 'all' ? r.regionRank : r.worldRank;
                const top = !!r.worldRank && r.worldRank <= 3 && region === 'all' && !country && !dSearch;
                const scale = topRating - floor || 1;
                return (
                  <tr key={r.discriminator} data-top={top} onClick={() => app.openPlayer(r.discriminator, gameId!)}>
                    <td style={{ paddingLeft: 18 }}>
                      <RankNumeral rank={shownRank} size={top ? 34 : 24} />
                    </td>
                    <td>
                      <Trend current={r.worldRank} previous={r.previousRank} />
                    </td>
                    <td>
                      <Group gap={10} wrap="nowrap">
                        <CountryChip country={r.country} inferred={r.homeCountry} />
                        <div style={{ minWidth: 0 }}>
                          <PlayerName prefix={r.prefix} gamertag={r.gamertag} size={top ? 18 : 15} />
                          {region !== 'all' && r.worldRank && (
                            <Text size="xs" c="dimmed">
                              #{r.worldRank} in the world
                            </Text>
                          )}
                          {!r.eligible && (
                            <Text size="xs" c="dimmed">
                              Unranked: {r.sets < minSets ? `${r.sets} sets` : r.qualifiedAt == null || (Number(activeDays) > 0 && Date.now() / 1000 - r.qualifiedAt > Number(activeDays) * 86400) ? 'no qualifying placement yet (weeklies don’t count on their own)' : 'inactive'}
                            </Text>
                          )}
                        </div>
                      </Group>
                    </td>
                    <td>
                      <Group gap={10} wrap="nowrap">
                        <HealthBar
                          value={(r.rating - floor) / scale}
                          spread={(r.rating - r.score) / scale}
                          width={150}
                          tone={top ? undefined : 'burst'}
                        />
                        <Text className="display num" fw={650} size="sm">
                          {Math.round(r.score)}
                        </Text>
                      </Group>
                    </td>
                    <td className="num-col">
                      <Text className="num" size="sm">
                        {Math.round(r.rating)}
                        <Text span c="dimmed" size="xs">
                          {' '}
                          ±{Math.round(r.rd)}
                        </Text>
                      </Text>
                    </td>
                    <td className="num-col">
                      <Text className="num" size="sm">
                        {r.wins}–{r.losses}
                      </Text>
                      <Text size="xs" c="dimmed" className="num">
                        {pct(r.wins, r.sets)}
                      </Text>
                    </td>
                    <td className="num-col">
                      <Text className="num" size="sm">
                        {r.eventsLastYear}
                      </Text>
                    </td>
                    <td className="num-col" style={{ paddingRight: 18 }}>
                      <Text size="sm" c={r.daysSinceLastEvent != null && r.daysSinceLastEvent > 180 ? 'dimmed' : undefined}>
                        {relative(r.lastEventAt)}
                      </Text>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {data && data.total > PAGE_SIZE && (
        <Group justify="space-between" mt="md">
          <Text size="sm" c="dimmed">
            {num((page - 1) * PAGE_SIZE + 1)}–{num(Math.min(page * PAGE_SIZE, data.total))} of {num(data.total)}
          </Text>
          <Pagination total={Math.ceil(data.total / PAGE_SIZE)} value={page} onChange={setPage} size="sm" />
        </Group>
      )}
    </>
  );
}
