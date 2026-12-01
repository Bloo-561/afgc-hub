// src/renderer/pages/Games.tsx
//
// Which games the app follows. Tracked games show up everywhere; games found
// in imports wait in "Needs review"; blocked games never come back.
import { KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Button, Group, Loader, SegmentedControl, Tabs, Text, TextInput } from '@mantine/core';
import { IconBan, IconCheck, IconDeviceGamepad2, IconLink, IconPhoto, IconPlus, IconSearch } from '@tabler/icons-react';
import type { GameRow, GameStatus } from '../../shared/api';
import { api } from '../lib/api';
import { useQuery } from '../lib/hooks';
import { num, plural, relative } from '../lib/format';
import { notifyError, notifyInfo, notifyOk, useApp } from '../lib/app-context';
import { EmptyState, PageHeader } from '../components/ui';
import { GameLogo, gameShort, notifyWithAction } from './people/helpers';
import { GameDetailView, type GameActions } from './people/GameDetail';
import { AddGameModal } from './people/AddGameModal';
import { MergeGameModal, type MergeChoice } from './people/MergeGameModal';
import { LinkSeriesModal } from './people/LinkSeriesModal';
import '../styles/people.css';

type Tab = 'tracked' | 'pending' | 'blocked';
type SortKey = 'name' | 'events' | 'recent';

const STATUS_OF: Record<Tab, GameStatus> = { tracked: 'active', pending: 'pending', blocked: 'blocked' };
const tabOf = (s: GameStatus): Tab | null => (s === 'active' ? 'tracked' : s === 'pending' ? 'pending' : s === 'blocked' ? 'blocked' : null);

const TAB_NOTE: Record<Tab, string> = {
  tracked: '',
  pending: 'New games found in your imports. Track the ones you follow and block the rest.',
  blocked: 'Your block list. Only the name and start.gg ID are kept; imports and searches skip these games and tournaments.',
};

/** Tab, selection and sort survive leaving the page for the rest of the session. */
const memory = { tab: 'tracked' as Tab, selected: {} as Partial<Record<Tab, number>>, sort: 'name' as SortKey };

interface ListItem {
  g: GameRow;
  nested: boolean;
}

function GameListRow({ item, selected, canonical, onSelect }: { item: ListItem; selected: boolean; canonical: GameRow | null; onSelect: () => void }) {
  const { g, nested } = item;
  return (
    <button className="game-row" data-selected={selected} data-alias={nested} data-game-id={g.gameId} onClick={onSelect} aria-current={selected ? 'true' : undefined}>
      <GameLogo name={g.name} abbr={g.abbr} url={g.logoUrl} size={nested ? 28 : 34} />
      <span style={{ display: 'block', minWidth: 0, flex: 1 }}>
        <span className="game-row-name truncate">{g.name}</span>
        <span className="game-row-meta truncate">
          {g.aliasOf != null ? (
            <>Counts as {canonical ? gameShort(canonical) : 'another game'}</>
          ) : (
            <>
              {g.abbr && <span className="abbr-tag">{g.abbr} </span>}
              {g.status === 'blocked'
                ? g.blockedAt ? `Blocked ${relative(g.blockedAt)}` : 'Blocked'
                : g.eventCount ? `${plural(g.eventCount, 'event')}, ${plural(g.playerCount, 'player')}` : g.status === 'active' ? 'No events yet' : 'No events stored'}
            </>
          )}
        </span>
      </span>
      {g.lastEventAt ? (
        <span className="game-row-meta" style={{ flexShrink: 0, textAlign: 'right' }}>
          {relative(g.lastEventAt)}
        </span>
      ) : null}
    </button>
  );
}

/** A blocked game: just its name and ID, and a way back. */
function BlockedGamePanel({ g, onUnblock }: { g: GameRow; onUnblock: () => void }) {
  return (
    <div className="panel" style={{ padding: 20 }}>
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Text className="display" fw={650} size="xl">
            {g.name}
          </Text>
          <Text size="sm" c="dimmed" mt={4}>
            start.gg ID {g.gameId}
            {g.blockedAt ? ` · blocked ${relative(g.blockedAt)}` : ''}
          </Text>
        </div>
        <Button variant="default" leftSection={<IconCheck size={16} />} onClick={onUnblock}>
          Unblock and track
        </Button>
      </Group>
      <Text size="sm" c="dimmed" mt="md">
        Nothing else about this game is stored. Imports skip its events. If you unblock it, import its tournaments again to get results.
      </Text>
    </div>
  );
}

/** Tournaments on the block list (block one from the import window). */
function BlockedTournamentsPanel() {
  const list = useQuery(() => api.games.blockedTournaments(), [], ['games', 'tournaments']);
  const rows = list.data || [];
  const unblock = async (id: number) => {
    try {
      const r = await api.games.unblockTournament(id);
      notifyOk(r.message);
      list.reload();
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <div className="panel" style={{ padding: 20, marginTop: 12 }}>
      <Text fw={650} mb={4}>
        Blocked tournaments {rows.length ? <span style={{ color: 'var(--afgc-dim)', fontWeight: 500 }}>{rows.length}</span> : null}
      </Text>
      {rows.length === 0 ? (
        <Text size="sm" c="dimmed">
          None. In the import window, “Block tournament” keeps a tournament out for good.
        </Text>
      ) : (
        rows.map((t) => (
          <Group key={t.id} justify="space-between" wrap="nowrap" py={6} style={{ borderTop: '1px solid var(--afgc-line-soft)' }}>
            <div style={{ minWidth: 0 }}>
              <Text size="sm" fw={600} className="truncate">
                {t.name || `Tournament ${t.id}`}
              </Text>
              {t.blockedAt ? (
                <Text size="xs" c="dimmed">
                  Blocked {relative(t.blockedAt)}
                </Text>
              ) : null}
            </div>
            <Button size="xs" variant="default" onClick={() => void unblock(t.id)}>
              Unblock
            </Button>
          </Group>
        ))
      )}
    </div>
  );
}

export default function Games() {
  const app = useApp();
  const list = useQuery(() => api.games.list(), [], ['games']);
  const settings = useQuery(() => api.settings.get(), [], ['settings']);
  const games = list.data || [];
  const byId = useMemo(() => new Map(games.map((g) => [g.gameId, g])), [games]);

  const initialTab: Tab = app.params.tab === 'tracked' || app.params.tab === 'pending' || app.params.tab === 'blocked' ? app.params.tab : memory.tab;
  const [tab, setTabState] = useState<Tab>(initialTab);
  // The game the user picked. If it isn't in the visible list (search, reload), the first row shows instead.
  const [selectedId, setSelectedId] = useState<number | null>(app.params.gameId ? Number(app.params.gameId) : memory.selected[initialTab] ?? null);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<SortKey>(memory.sort);
  const [adding, setAdding] = useState(false);
  const [linking, setLinking] = useState(false);
  const suggestions = useQuery(() => api.games.linkSuggestions(), [], ['games']);
  const [merging, setMerging] = useState<{ game: GameRow; target: number | null } | null>(null);

  const setTab = (t: Tab) => {
    setTabState(t);
    setSearch('');
    setSelectedId(memory.selected[t] ?? null);
  };

  // Links from elsewhere: go('games', { tab: 'pending' }) or go('games', { gameId }).
  const applied = useRef<Record<string, any> | null>(null);
  useEffect(() => {
    if (!list.data || applied.current === app.params) return;
    applied.current = app.params;
    const p = app.params;
    if (p.gameId) {
      const g = list.data.find((x) => x.gameId === Number(p.gameId));
      const t = g ? tabOf(g.status) : null;
      if (g && t) {
        setTabState(t);
        setSearch('');
        setSelectedId(g.gameId);
        return;
      }
    }
    if (p.tab === 'tracked' || p.tab === 'pending' || p.tab === 'blocked') setTab(p.tab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, app.params]);

  const counts = useMemo(() => {
    const c = { tracked: 0, pending: 0, blocked: 0 };
    for (const g of games) {
      const t = tabOf(g.status);
      if (t) c[t]++;
    }
    return c;
  }, [games]);

  const items: ListItem[] = useMemo(() => {
    const status = STATUS_OF[tab];
    const q = search.trim().toLowerCase();
    let rows = games.filter((g) => g.status === status);
    if (q) rows = rows.filter((g) => g.name.toLowerCase().includes(q) || g.abbr.toLowerCase().includes(q) || String(g.gameId) === q);
    const byName = (a: GameRow, b: GameRow) => a.name.localeCompare(b.name);
    rows.sort(
      sort === 'events'
        ? (a, b) => b.eventCount - a.eventCount || byName(a, b)
        : sort === 'recent'
          ? (a, b) => (b.lastEventAt || 0) - (a.lastEventAt || 0) || byName(a, b)
          : byName
    );
    if (q) return rows.map((g) => ({ g, nested: false }));
    // Show each extra start.gg listing right under the game it counts as.
    const inTab = new Set(rows.map((g) => g.gameId));
    const children = new Map<number, GameRow[]>();
    const top: GameRow[] = [];
    for (const g of rows) {
      if (g.aliasOf != null && inTab.has(g.aliasOf)) children.set(g.aliasOf, [...(children.get(g.aliasOf) || []), g]);
      else top.push(g);
    }
    const out: ListItem[] = [];
    for (const g of top) {
      out.push({ g, nested: false });
      for (const c of children.get(g.gameId) || []) out.push({ g: c, nested: true });
    }
    return out;
  }, [games, tab, search, sort]);

  const shownId = selectedId != null && items.some((i) => i.g.gameId === selectedId) ? selectedId : items[0]?.g.gameId ?? null;

  useEffect(() => {
    memory.tab = tab;
    memory.sort = sort;
    if (shownId != null) memory.selected[tab] = shownId;
  }, [tab, sort, shownId]);

  // Bring the selected row into view (after links, keyboard moves or a cleared search).
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (shownId == null) return;
    scroller.current?.querySelector<HTMLElement>(`[data-game-id="${shownId}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [shownId, tab, search]);

  // Each game's page starts at the top.
  const detailPane = useRef<HTMLDivElement>(null);
  useEffect(() => {
    detailPane.current?.scrollTo({ top: 0 });
  }, [shownId]);

  const onListKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const ids = items.map((i) => i.g.gameId);
    const i = shownId == null ? -1 : ids.indexOf(shownId);
    const next = ids[Math.max(0, Math.min(ids.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    if (next != null) {
      setSelectedId(next);
      requestAnimationFrame(() => scroller.current?.querySelector<HTMLElement>(`[data-game-id="${next}"]`)?.focus({ preventScroll: true }));
    }
  };

  const selected = shownId != null ? byId.get(shownId) ?? null : null;
  const detail = useQuery(() => (shownId != null ? api.games.detail(shownId) : Promise.resolve(null)), [shownId], ['games', 'rankings']);
  const detailData = detail.data && detail.data.gameId === shownId ? detail.data : null;

  const reloadAll = () => {
    list.reload();
    detail.reload();
  };

  /** The row to select once `id` leaves the current list. */
  const neighbour = (id: number): number | null => {
    const ids = items.map((i) => i.g.gameId).filter((x) => x === id || byId.get(x)?.aliasOf !== id);
    const i = ids.indexOf(id);
    return ids[i + 1] ?? ids[i - 1] ?? null;
  };

  /* ───────────── actions ───────────── */

  /** After games leave the list, drop a search that would now show nothing. */
  const clearSearchIfEmptied = (gone: Set<number>) => {
    if (search.trim() && items.every((i) => gone.has(i.g.gameId) || (i.g.aliasOf != null && gone.has(i.g.aliasOf)))) setSearch('');
  };

  const restoreStatuses = async (prev: Array<{ gameId: number; status: GameStatus }>) => {
    try {
      for (const s of ['active', 'pending'] as const) {
        const ids = prev.filter((p) => p.status === s).map((p) => p.gameId);
        if (ids.length) await api.games.setStatus(ids, s);
      }
      notifyOk('Undone.');
    } catch (e) {
      notifyError(e);
    }
  };

  const blockGames = async (targets: GameRow[]) => {
    if (!targets.length) return;
    const ids = new Set(targets.map((t) => t.gameId));
    // The main process blocks every extra start.gg listing of a blocked game too.
    const family = games.filter((g) => ids.has(g.gameId) || (g.aliasOf != null && ids.has(g.aliasOf)));
    const extra = family.length - targets.length;
    const events = family.reduce((n, g) => n + g.eventCount, 0);
    const sets = family.reduce((n, g) => n + g.setCount, 0);
    const one = targets.length === 1 ? targets[0] : null;
    const { confirmed } = await app.confirm({
      title: one ? `Block ${one.name}?` : `Block ${plural(targets.length, 'game')}?`,
      danger: true,
      message: (
        <>
          <p style={{ margin: '0 0 10px' }}>
            {one ? 'It' : 'They'} will never show up again. Imports skip {one ? 'its' : 'their'} events, and {one ? 'it stays' : 'they stay'} out of rankings,
            circuits, search and the dashboard.
            {extra > 0 ? ` ${plural(extra, 'other start.gg listing')} of ${one ? 'this game' : 'these games'} will be blocked too.` : ''}
          </p>
          <p style={{ margin: 0, color: 'var(--afgc-dim)' }}>
            {one ? 'It goes' : 'They go'} on your block list: only the name and start.gg ID are kept.
            {events > 0
              ? ` Its ${num(events)} events and ${num(sets)} sets are removed from your database; import those tournaments again to get them back.${settings.data?.autoBackup ? ' A backup is saved first.' : ''}`
              : ''}
          </p>
        </>
      ),
      confirmLabel: one ? 'Block game' : `Block ${plural(targets.length, 'game')}`,
    });
    if (!confirmed) return;
    const purge = true;
    const prev = family.map((g) => ({ gameId: g.gameId, status: g.status }));
    const next = shownId != null && ids.has(shownId) ? neighbour(shownId) : shownId;
    try {
      const r = await api.games.setStatus([...ids], 'blocked', { purgeData: purge });
      setSelectedId(next);
      clearSearchIfEmptied(ids);
      const who = one ? one.name : plural(targets.length, 'game');
      if (r.deletedEvents) notifyOk(`Blocked ${who} and removed ${one ? 'its' : 'their'} ${plural(r.deletedEvents, 'event')}.`);
      else notifyWithAction(`Blocked ${who}.`, 'Undo', () => void restoreStatuses(prev));
    } catch (e) {
      notifyError(e);
    }
  };

  const trackGames = async (targets: GameRow[], opts: { confirm?: boolean } = {}) => {
    if (!targets.length) return;
    const one = targets.length === 1 ? targets[0] : null;
    if (opts.confirm) {
      const { confirmed } = await app.confirm({
        title: one ? `Track ${one.name}?` : `Track ${plural(targets.length, 'game')}?`,
        message: one
          ? 'It comes off your block list and shows up in imports, rankings and search again. Import its tournaments again to get the results back.'
          : 'They show up in imports, rankings, search and the dashboard. Rankings for them are built in the background.',
        confirmLabel: one ? 'Track game' : `Track ${plural(targets.length, 'game')}`,
      });
      if (!confirmed) return;
    }
    const prev = targets.map((g) => ({ gameId: g.gameId, status: g.status }));
    const next = shownId != null && targets.some((t) => t.gameId === shownId) ? neighbour(shownId) : shownId;
    try {
      await api.games.setStatus(
        targets.map((t) => t.gameId),
        'active'
      );
      setSelectedId(next);
      clearSearchIfEmptied(new Set(targets.map((t) => t.gameId)));
      if (one) {
        notifyWithAction(`Now tracking ${one.name}.`, 'Show', () => {
          memory.selected.tracked = one.gameId;
          setTabState('tracked');
          setSearch('');
          setSelectedId(one.gameId);
        });
      } else {
        const back = prev.filter((p) => p.status === 'pending');
        if (back.length) notifyWithAction(`Now tracking ${plural(targets.length, 'game')}.`, 'Undo', () => void restoreStatuses(back));
        else notifyOk(`Now tracking ${plural(targets.length, 'game')}.`);
      }
    } catch (e) {
      notifyError(e);
    }
  };

  const doMerge = async ({ aliasId, canonicalId }: MergeChoice) => {
    const alias = byId.get(aliasId);
    const main = byId.get(canonicalId);
    try {
      const r = await api.games.setAlias(aliasId, canonicalId);
      if (!r.ok) throw new Error(r.message);
      reloadAll();
      notifyWithAction(`${alias?.name ?? 'That game'} now counts as ${main ? gameShort(main) : 'the other game'}. Rankings are rebuilding.`, 'Undo', () => {
        void api.games
          .setAlias(aliasId, null)
          .then(() => {
            reloadAll();
            notifyOk('They’re separate games again.');
          })
          .catch(notifyError);
      });
    } catch (e) {
      notifyError(e);
    }
  };

  const separate = async (alias: { gameId: number; name: string }, canonical: GameRow) => {
    const { confirmed } = await app.confirm({
      title: `Separate ${alias.name}?`,
      message: `It stops counting as ${canonical.name} and gets its own rankings again. Rankings rebuild in the background.`,
      confirmLabel: 'Separate',
    });
    if (!confirmed) return;
    try {
      const r = await api.games.setAlias(alias.gameId, null);
      if (!r.ok) throw new Error(r.message);
      reloadAll();
      notifyWithAction(`${alias.name} is its own game again.`, 'Undo', () => {
        void api.games
          .setAlias(alias.gameId, canonical.gameId)
          .then(() => {
            reloadAll();
            notifyOk(`${alias.name} counts as ${gameShort(canonical)} again.`);
          })
          .catch(notifyError);
      });
    } catch (e) {
      notifyError(e);
    }
  };

  const actions: GameActions = {
    track: (g) => void trackGames([g]),
    block: (g) => void blockGames([g]),
    unblock: (g) => void trackGames([g], { confirm: true }),
    merge: (g, targetId) => setMerging({ game: g, target: targetId ?? null }),
    separate: (a, c) => void separate(a, c),
    select: (id) => {
      const g = byId.get(id);
      const t = g ? tabOf(g.status) : null;
      if (!g || !t) return;
      if (t !== tab) {
        setTabState(t);
        setSearch('');
      }
      setSelectedId(id);
    },
    openRankings: (g) => app.go('rankings', { gameId: g.aliasOf ?? g.gameId }),
    saveAbbr: async (g, abbr) => {
      try {
        await api.games.update(g.gameId, { abbr });
        reloadAll();
        notifyOk(abbr ? `Short name set to ${abbr}.` : 'Short name removed.');
      } catch (e) {
        notifyError(e);
        throw e;
      }
    },
    refresh: async (g) => {
      try {
        const r = await api.games.refreshFromStartgg(g.gameId);
        reloadAll();
        notifyOk(r.message.replace(/^Updated: /, 'Updated from start.gg: ').replace(' + logo', ' and the logo'), g.name);
      } catch (e) {
        notifyError(e, 'Couldn’t update from start.gg');
      }
    },
  };

  const missingLogos = games.filter((g) => g.status === 'active' && !g.logoUrl).length;
  const fetchLogos = async () => {
    try {
      await api.games.fetchMissingLogos();
      notifyInfo('Fetching logos in the background. Progress is in Tasks.');
    } catch (e) {
      notifyError(e);
    }
  };

  const pendingRows = tab === 'pending' ? games.filter((g) => g.status === 'pending') : [];

  const tabEmpty = !!list.data && counts[tab] === 0;

  return (
    <div className="games-page">
      <PageHeader
        title="Games"
        subtitle={list.data ? `Following ${plural(counts.tracked, 'game')}. Blocked games never come back.` : undefined}
        actions={
          <>
            {missingLogos > 0 && (
              <Button variant="default" leftSection={<IconPhoto size={16} />} onClick={fetchLogos}>
                Get {plural(missingLogos, 'missing logo')}
              </Button>
            )}
            {(suggestions.data?.length || 0) > 0 && (
              <Button variant="default" leftSection={<IconLink size={16} />} onClick={() => setLinking(true)}>
                Link {plural(suggestions.data!.length, 'series', 'series')}
              </Button>
            )}
            <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
              Add a game
            </Button>
          </>
        }
      >
        <Tabs value={tab} onChange={(v) => v && setTab(v as Tab)}>
          <Tabs.List>
            <Tabs.Tab value="tracked" rightSection={<span className="tab-count">{list.data ? num(counts.tracked) : ''}</span>}>
              Tracked
            </Tabs.Tab>
            <Tabs.Tab value="pending" rightSection={<span className="tab-count">{list.data ? num(counts.pending) : ''}</span>}>
              Needs review
            </Tabs.Tab>
            <Tabs.Tab value="blocked" rightSection={<span className="tab-count">{list.data ? num(counts.blocked) : ''}</span>}>
              Block list
            </Tabs.Tab>
          </Tabs.List>
        </Tabs>
        {TAB_NOTE[tab] && (
          <Text size="sm" c="dimmed">
            {TAB_NOTE[tab]}
          </Text>
        )}
      </PageHeader>

      {list.error && !list.data ? (
        <div className="panel">
          <EmptyState title="Couldn’t load games">{list.error}</EmptyState>
        </div>
      ) : !list.data ? (
        <Group p="xl" justify="center">
          <Loader />
        </Group>
      ) : tabEmpty ? (
        <div className="panel">
          {tab === 'pending' ? (
            <EmptyState icon={<IconCheck size={40} />} title="Nothing to review">
              When an import finds a game you haven’t decided on, it waits here so you can track it or block it for good.
            </EmptyState>
          ) : tab === 'blocked' ? (
            <>
              <EmptyState icon={<IconBan size={40} />} title="No blocked games">
                Block a game from its page, or from the import window, and it never shows up again.
              </EmptyState>
              <BlockedTournamentsPanel />
            </>
          ) : (
            <EmptyState
              icon={<IconDeviceGamepad2 size={40} />}
              title="No tracked games"
              action={
                <Button leftSection={<IconPlus size={16} />} onClick={() => setAdding(true)}>
                  Add a game
                </Button>
              }
            >
              Track the games you follow and their events show up when you import tournaments.
            </EmptyState>
          )}
        </div>
      ) : (
        <div className="games-layout">
          <section className="panel games-list" aria-label="Games">
            <div className="games-list-tools">
              <TextInput
                placeholder="Find a game"
                leftSection={<IconSearch size={15} />}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
                aria-label="Find a game"
              />
              <Group justify="space-between" mt={8} gap={8} wrap="nowrap">
                <SegmentedControl
                  size="xs"
                  value={sort}
                  onChange={(v) => setSort(v as SortKey)}
                  data={[
                    { value: 'name', label: 'Name' },
                    { value: 'events', label: 'Events' },
                    { value: 'recent', label: 'Latest' },
                  ]}
                  aria-label="Sort games"
                />
                <Text size="xs" c="dimmed" className="num">
                  {search.trim() ? `${num(items.length)} of ${num(counts[tab])}` : plural(counts[tab], 'game')}
                </Text>
              </Group>
              {tab === 'pending' && pendingRows.length > 1 && (
                <Group gap={6} mt={8} grow>
                  <Button size="xs" leftSection={<IconCheck size={14} />} onClick={() => void trackGames(pendingRows, { confirm: true })}>
                    Track all
                  </Button>
                  <Button size="xs" variant="light" color="red" leftSection={<IconBan size={14} />} onClick={() => void blockGames(pendingRows)}>
                    Block all
                  </Button>
                </Group>
              )}
            </div>
            <div className="games-list-scroll" ref={scroller} onKeyDown={onListKey}>
              {items.length === 0 ? (
                <Text size="sm" c="dimmed" p="md" ta="center">
                  No {tab === 'tracked' ? 'tracked' : tab === 'pending' ? 'new' : 'blocked'} game matches “{search.trim()}”.
                </Text>
              ) : (
                items.map((item) => (
                  <GameListRow
                    key={item.g.gameId}
                    item={item}
                    selected={item.g.gameId === shownId}
                    canonical={item.g.aliasOf != null ? byId.get(item.g.aliasOf) ?? null : null}
                    onSelect={() => setSelectedId(item.g.gameId)}
                  />
                ))
              )}
            </div>
          </section>

          <div className="games-detail" ref={detailPane}>
            {selected && selected.status === 'blocked' ? (
              <BlockedGamePanel g={selected} onUnblock={() => void trackGames([selected], { confirm: true })} />
            ) : selected ? (
              <GameDetailView row={selected} detail={detailData} error={detail.error} games={games} actions={actions} />
            ) : (
              <div className="panel">
                <EmptyState icon={<IconDeviceGamepad2 size={40} />} title="Pick a game">
                  Choose a game on the left to see its events, top players and characters.
                </EmptyState>
              </div>
            )}
            {tab === 'blocked' && <BlockedTournamentsPanel />}
          </div>
        </div>
      )}

      <LinkSeriesModal opened={linking} groups={suggestions.data || []} onClose={() => setLinking(false)} />
      <AddGameModal
        opened={adding}
        onClose={() => setAdding(false)}
        onTracked={(id) => {
          list.reload();
          memory.selected.tracked = id;
          if (tab === 'tracked') setSelectedId(id);
        }}
      />
      <MergeGameModal
        game={merging?.game ?? null}
        games={games}
        initialTarget={merging?.target}
        opened={!!merging}
        onClose={() => setMerging(null)}
        onConfirm={doMerge}
      />
    </div>
  );
}
