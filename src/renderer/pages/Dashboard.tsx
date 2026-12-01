// src/renderer/pages/Dashboard.tsx
import { useMemo, useRef, useState } from 'react';
import { ActionIcon, Badge, Button, Grid, Group, Loader, Popover, Stack, Tabs, Text, TextInput, Tooltip } from '@mantine/core';
import {
  IconAlertTriangle,
  IconChevronLeft,
  IconChevronRight,
  IconCircleCheck,
  IconDeviceGamepad2,
  IconKey,
  IconRadar2,
  IconRefresh,
  IconChartBar,
  IconListSearch,
  IconCopy,
  IconBolt,
  IconArrowUpRight,
  IconArrowDownRight,
  IconTicket,
  IconPhoto,
  IconPencil,
} from '@tabler/icons-react';
import type { AttentionItem, DigestEvent, TournamentCard } from '../../shared/api';
import { api } from '../lib/api';
import { useQuery } from '../lib/hooks';
import { formatRange, num, relative } from '../lib/format';
import { notifyError, notifyInfo, notifyOk, useApp } from '../lib/app-context';
import { CountryChip, EmptyState, HealthBar, Panel, PlayerName, RankNumeral } from '../components/ui';

function useActions() {
  const app = useApp();
  return {
    updateResults: async () => {
      try {
        await api.importer.updateUnfinished();
        notifyInfo('Pulling the latest results from start.gg in the background.', 'Updating results');
      } catch (e) {
        notifyError(e);
      }
    },
    rebuild: async () => {
      try {
        await api.rankings.recompute();
        notifyInfo('Rankings are rebuilding in the background.');
      } catch (e) {
        notifyError(e);
      }
    },
    go: app.go,
    openImport: app.openImport,
  };
}

function AttentionRow({ item }: { item: AttentionItem }) {
  const a = useActions();
  const action: Record<AttentionItem['kind'], { label: string; run: () => void; icon: typeof IconRefresh }> = {
    'needs-results': { label: 'Update results', run: a.updateResults, icon: IconRefresh },
    'missing-standings': { label: 'Update results', run: a.updateResults, icon: IconRefresh },
    'pending-games': { label: 'Review games', run: () => a.go('games', { tab: 'pending' }), icon: IconDeviceGamepad2 },
    'ratings-stale': { label: 'Rebuild rankings', run: a.rebuild, icon: IconChartBar },
    'no-token': { label: 'Add token', run: () => a.go('settings'), icon: IconKey },
    'unassigned-events': { label: 'Show events', run: () => a.go('tournaments', { status: 'all' }), icon: IconListSearch },
  };
  const act = action[item.kind];
  return (
    <Group justify="space-between" wrap="nowrap" py={10} style={{ borderTop: '1px solid var(--afgc-line-soft)' }}>
      <Group gap={12} wrap="nowrap" style={{ minWidth: 0 }}>
        <IconAlertTriangle size={18} color={item.kind === 'no-token' ? 'var(--afgc-burst)' : 'var(--afgc-gold)'} style={{ flexShrink: 0 }} />
        <div style={{ minWidth: 0 }}>
          <Text fw={600} size="sm">
            {item.title}
          </Text>
          <Text size="xs" c="dimmed" className="truncate">
            {item.detail}
          </Text>
        </div>
      </Group>
      <Button size="xs" variant="light" leftSection={<act.icon size={14} />} onClick={act.run} style={{ flexShrink: 0 }}>
        {act.label}
      </Button>
    </Group>
  );
}

function TournamentLine({ t }: { t: TournamentCard }) {
  const app = useApp();
  return (
    <button className="row-button" onClick={() => app.openTournament(t.tournamentId)}>
      <div style={{ width: 118, flexShrink: 0 }}>
        <Text className="display" fw={650} size="sm" style={{ whiteSpace: 'nowrap' }}>
          {formatRange(t.startAt, t.endAt)}
        </Text>
        <Text size="xs" c="dimmed">
          {t.status === 'live' ? 'now' : relative(t.startAt)}
        </Text>
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <Group gap={6} wrap="nowrap">
          {t.status === 'live' && <span className="live-dot" />}
          <Text size="sm" fw={600} className="truncate">
            {t.name}
          </Text>
        </Group>
        <Text size="xs" c="dimmed" className="truncate">
          {t.isOnline ? 'Online' : [t.city, t.countryCode].filter(Boolean).join(', ') || 'Location TBA'}
          {t.games.length > 0 && (
            <Text span size="xs" c="azure.3" ml={10}>
              {t.games.slice(0, 4).join(', ')}
              {t.games.length > 4 ? ` +${t.games.length - 4}` : ''}
            </Text>
          )}
        </Text>
      </div>
      {t.attendees ? (
        <Text size="xs" c="dimmed" className="num" style={{ flexShrink: 0 }}>
          {num(t.attendees)} entrants
        </Text>
      ) : null}
    </button>
  );
}

function Calendar({ tournaments }: { tournaments: TournamentCard[] }) {
  const app = useApp();
  const today = new Date();
  const [cursor, setCursor] = useState(new Date(today.getFullYear(), today.getMonth(), 1));
  const days = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);
  const byDay = useMemo(() => {
    const m = new Map<string, TournamentCard[]>();
    for (const t of tournaments) {
      if (!t.startAt) continue;
      const s = new Date(t.startAt * 1000);
      const e = new Date((t.endAt && t.endAt > t.startAt ? t.endAt : t.startAt) * 1000);
      for (let d = new Date(s.getFullYear(), s.getMonth(), s.getDate()); d <= e; d.setDate(d.getDate() + 1)) {
        const key = d.toDateString();
        m.set(key, [...(m.get(key) || []), t]);
        if (m.size > 2000) break;
      }
    }
    return m;
  }, [tournaments]);
  const weeks = days.slice(35).some((d) => d.getMonth() === cursor.getMonth()) ? days : days.slice(0, 35);
  return (
    <Panel
      title={cursor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
      actions={
        <>
          <ActionIcon variant="subtle" color="gray" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Previous month">
            <IconChevronLeft size={16} />
          </ActionIcon>
          <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setCursor(new Date(today.getFullYear(), today.getMonth(), 1))}>
            Today
          </Button>
          <ActionIcon variant="subtle" color="gray" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Next month">
            <IconChevronRight size={16} />
          </ActionIcon>
        </>
      }
    >
      <div className="cal-grid" style={{ marginBottom: 4 }}>
        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
          <Text key={d} size="xs" c="dimmed" ta="center">
            {d}
          </Text>
        ))}
      </div>
      <div className="cal-grid">
        {weeks.map((d) => {
          const list = byDay.get(d.toDateString()) || [];
          return (
            <div key={d.toISOString()} className="cal-day" data-today={d.toDateString() === today.toDateString()} data-outside={d.getMonth() !== cursor.getMonth()}>
              <Text size="xs" c={d.toDateString() === today.toDateString() ? 'burst.3' : 'dimmed'} fw={600}>
                {d.getDate()}
              </Text>
              {list.slice(0, 2).map((t) => (
                <button key={t.tournamentId} className="cal-event" data-status={t.status} onClick={() => app.openTournament(t.tournamentId)} title={t.name}>
                  {t.name}
                </button>
              ))}
              {list.length > 2 && (
                <Text size="xs" c="dimmed" mt={2}>
                  +{list.length - 2} more
                </Text>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

function TopOfTheWorld() {
  const app = useApp();
  const top = useQuery(() => api.rankings.topByGame(5, 6), [], ['rankings']);
  const [tab, setTab] = useState<string | null>(null);
  const list = top.data || [];
  const active = list.find((g) => String(g.game.gameId) === tab) || list[0];
  return (
    <Panel
      title="Top of the world"
      actions={
        <Button size="compact-sm" variant="subtle" onClick={() => app.go('rankings', active ? { gameId: active.game.gameId } : {})}>
          Open rankings
        </Button>
      }
    >
      {top.loading && !top.data ? (
        <Loader size="sm" />
      ) : !list.length ? (
        <Text size="sm" c="dimmed">
          Rankings appear here once they are built.
        </Text>
      ) : (
        <>
          <Tabs value={active ? String(active.game.gameId) : null} onChange={setTab} variant="pills" radius="sm" mb="sm">
            <Tabs.List>
              {list.map((g) => (
                <Tabs.Tab key={g.game.gameId} value={String(g.game.gameId)} size="xs" px={10} py={4}>
                  {g.game.abbr || g.game.name.split(':')[0]}
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs>
          {active && (
            <Stack gap={2}>
              {active.players.map((p) => {
                const max = active.players[0]?.rating || 1;
                return (
                  <button key={p.discriminator} className="row-button" onClick={() => app.openPlayer(p.discriminator, active.game.gameId)}>
                    <div style={{ width: 28, textAlign: 'center' }}>
                      <RankNumeral rank={p.worldRank} size={22} />
                    </div>
                    <CountryChip country={p.country} inferred={p.homeCountry} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <PlayerName prefix={p.prefix} gamertag={p.gamertag} />
                    </div>
                    <HealthBar value={(p.rating - 1500) / (max - 1500 || 1)} spread={(p.rating - p.score) / (max - 1500 || 1)} width={90} tone={p.worldRank === 1 ? undefined : 'burst'} />
                    <Text className="display num" fw={650} size="sm" w={40} ta="right">
                      {Math.round(p.score)}
                    </Text>
                  </button>
                );
              })}
            </Stack>
          )}
        </>
      )}
    </Panel>
  );
}

/* ───────────── the week ───────────── */

/** Monday 00:00 (local) of the week `offset` weeks from this one, in unix seconds. */
function weekStart(offset: number): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
  return Math.floor(d.getTime() / 1000);
}

function DigestLine({ e }: { e: DigestEvent }) {
  const app = useApp();
  return (
    <button className="row-button" onClick={() => app.openTournament(e.tournamentId)} style={{ alignItems: 'flex-start' }}>
      <div style={{ width: 62, flexShrink: 0, paddingTop: 2 }}>
        <Badge size="sm" variant="light" color="azure" w={58}>
          {e.game}
        </Badge>
        {e.tier && e.tier !== '—' && (
          <Text size="xs" c="dimmed" ta="center" mt={2}>
            Tier {e.tier}
          </Text>
        )}
      </div>
      <div style={{ minWidth: 0, flex: 1 }}>
        <Group gap={6} wrap="nowrap" justify="space-between">
          <Text size="sm" fw={600} className="truncate">
            {e.tournament}
          </Text>
          <Text size="xs" c="dimmed" className="num" style={{ flexShrink: 0 }}>
            {e.entrants ? `${num(e.entrants)} entrants` : ''}
          </Text>
        </Group>
        <Stack gap={0} mt={2}>
          {e.top.map((p) => (
            <Group key={`${p.placement}-${p.discriminator}`} gap={6} wrap="nowrap">
              <Text size="xs" w={16} c={p.placement === 1 ? 'gold.4' : 'dimmed'} fw={700} className="num">
                {p.placement}
              </Text>
              <CountryChip country={p.country} />
              <PlayerName prefix={p.prefix} gamertag={p.gamertag} size={13} />
            </Group>
          ))}
        </Stack>
      </div>
    </button>
  );
}

function ThisWeek() {
  const app = useApp();
  const [offset, setOffset] = useState(0);
  const from = weekStart(offset);
  const to = weekStart(offset + 1);
  const q = useQuery(() => api.dashboard.weekDigest(from, to), [from], ['tournaments', 'rankings', 'players']);
  const d = q.data;
  const majors = (d?.events || []).filter((e) => !e.recurring);
  const weeklies = (d?.events || []).filter((e) => e.recurring);
  const label =
    offset === 0
      ? 'This week'
      : offset === -1
        ? 'Last week'
        : `Week of ${new Date(from * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  const copy = async () => {
    if (!d) return;
    try {
      await api.app.copyText(d.post);
      notifyOk('The week’s results are on your clipboard, ready to post.', 'Copied');
    } catch (e) {
      notifyError(e);
    }
  };
  return (
    <Panel
      title={`${label} in results`}
      actions={
        <>
          <ActionIcon variant="subtle" color="gray" onClick={() => setOffset(offset - 1)} aria-label="Previous week">
            <IconChevronLeft size={16} />
          </ActionIcon>
          <Button size="compact-xs" variant="subtle" color="gray" onClick={() => setOffset(0)} disabled={offset === 0}>
            This week
          </Button>
          <ActionIcon variant="subtle" color="gray" onClick={() => setOffset(Math.min(0, offset + 1))} disabled={offset === 0} aria-label="Next week">
            <IconChevronRight size={16} />
          </ActionIcon>
          <Tooltip label="Winners and top 3s, weekly winners and upsets as text with flag emoji">
            <Button size="compact-sm" variant="light" leftSection={<IconCopy size={13} />} onClick={copy} disabled={!d || !d.events.length}>
              Copy as post
            </Button>
          </Tooltip>
        </>
      }
    >
      {!d ? (
        <Loader size="sm" />
      ) : !d.events.length ? (
        <Text size="sm" c="dimmed">
          No results yet for {new Date(from * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} –{' '}
          {new Date((to - 1) * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.
        </Text>
      ) : (
        <Grid gutter="lg">
          <Grid.Col span={{ base: 12, md: 7 }}>
            <Text size="xs" c="dimmed" fw={700} tt="uppercase" mb={4}>
              Events ({majors.length})
            </Text>
            {majors.length ? (
              <Stack gap={0}>
                {majors.slice(0, 8).map((e) => (
                  <DigestLine key={e.eventId} e={e} />
                ))}
                {majors.length > 8 && (
                  <Text size="xs" c="dimmed" mt={4}>
                    +{majors.length - 8} more in the copied post and on the Tournaments page
                  </Text>
                )}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                Only weeklies this week.
              </Text>
            )}
          </Grid.Col>
          <Grid.Col span={{ base: 12, md: 5 }}>
            {d.upsets.length > 0 && (
              <>
                <Text size="xs" c="dimmed" fw={700} tt="uppercase" mb={4}>
                  Upsets
                </Text>
                <Stack gap={4} mb="md">
                  {d.upsets.slice(0, 5).map((u, i) => (
                    <button key={i} className="row-button" onClick={() => app.openTournament(u.tournamentId)}>
                      <IconBolt size={15} color="var(--afgc-gold)" style={{ flexShrink: 0 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Text size="sm" className="truncate">
                          <b>{u.winner.gamertag}</b> over {u.loser.gamertag} {u.score}
                        </Text>
                        <Text size="xs" c="dimmed" className="truncate">
                          {u.game}, {u.tournament}
                          {u.round ? ` · ${u.round}` : ''} · {Math.round(u.chance * 100)}% chance
                        </Text>
                      </div>
                    </button>
                  ))}
                </Stack>
              </>
            )}
            {weeklies.length > 0 && (
              <>
                <Text size="xs" c="dimmed" fw={700} tt="uppercase" mb={4}>
                  Weekly winners ({weeklies.length})
                </Text>
                <Stack gap={2}>
                  {weeklies.slice(0, 8).map((e) => (
                    <button key={e.eventId} className="row-button" onClick={() => app.openTournament(e.tournamentId)}>
                      <Badge size="xs" variant="light" color="gray" w={52} style={{ flexShrink: 0 }}>
                        {e.game}
                      </Badge>
                      {e.top[0] && <CountryChip country={e.top[0].country} />}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        {e.top[0] && <PlayerName prefix={e.top[0].prefix} gamertag={e.top[0].gamertag} size={13} />}
                        <Text size="xs" c="dimmed" className="truncate">
                          {e.tournament}
                        </Text>
                      </div>
                      <Text size="xs" c="dimmed" className="num" style={{ flexShrink: 0 }}>
                        {e.entrants || ''}
                      </Text>
                    </button>
                  ))}
                </Stack>
              </>
            )}
          </Grid.Col>
        </Grid>
      )}
    </Panel>
  );
}

/* ───────────── Tours: where each one stands, and who moved at its latest event ───────────── */

interface PulseMover { name: string; before: number; now: number; rankBefore: number; rankNow: number; note: 'direct' | 'in' | 'out' | ''; placement: number }
interface TourPulse {
  id: number; name: string; logo: string; hasPoints: boolean; slots: number; line: number; direct: number; regionSpots: number; eventsLeft: number;
  next: { name: string; startAt: number; tier: string } | null;
  last: { name: string; startAt: number; tier: string } | null;
  movers: PulseMover[]; dropped: string[]; leaders: Array<{ name: string; points: number; note: string }>;
}
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th'}`;
const shortDay = (s: number) => new Date(s * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

function Tours() {
  const app = useApp();
  const q = useQuery(() => (window as any).afgc.invoke('circuit:pulse') as Promise<TourPulse[]>, [], ['tournaments', 'players']);
  const tours = q.data || [];
  if (!tours.length) return null;
  return (
    <Panel
      title="Tours"
      actions={
        <Button size="compact-sm" variant="subtle" onClick={() => app.go('circuits')}>
          All tours
        </Button>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 14 }}>
        {tours.map((t) => (
          <div key={t.id} style={{ border: '1px solid var(--afgc-line-soft, #2a3350)', borderRadius: 8, padding: 12, minWidth: 0 }}>
            <Group gap={10} wrap="nowrap" mb={8} style={{ cursor: 'pointer' }} onClick={() => app.go('circuits')}>
              {t.logo && <img src={t.logo} alt="" style={{ width: 54, height: 36, objectFit: 'contain', flexShrink: 0 }} />}
              <div style={{ minWidth: 0 }}>
                <Text fw={700} truncate>
                  {t.name}
                </Text>
                <Text size="xs" c="dimmed" truncate>
                  {t.next ? `Next: ${t.next.name} · ${shortDay(t.next.startAt)}${t.next.tier ? ` · ${t.next.tier}` : ''}` : 'No events left'}
                  {t.eventsLeft > 1 ? ` · ${t.eventsLeft} left` : ''}
                </Text>
              </div>
            </Group>
            <Group gap={6} mb={8}>
              {t.direct > 0 && <Badge size="sm" variant="light" color="teal">{t.direct} qualified directly</Badge>}
              {t.hasPoints && t.slots > 0 && <Badge size="sm" variant="light">Top {t.slots} line: {t.line || '–'} pts</Badge>}
              {t.regionSpots > 0 && <Badge size="sm" variant="light" color="blue">{t.regionSpots} region spots</Badge>}
            </Group>
            {t.last && (
              <>
                <Text size="xs" c="dimmed" mb={4} style={{ textTransform: 'uppercase', letterSpacing: 1 }}>
                  After {t.last.name} ({shortDay(t.last.startAt)})
                </Text>
                {t.movers.length === 0 && t.dropped.length === 0 && (
                  <Text size="sm" c="dimmed">
                    Nobody's spot or points changed.
                  </Text>
                )}
                {t.movers.map((m) => {
                  const up = m.rankBefore === 0 || m.rankNow < m.rankBefore;
                  const tone = m.note === 'out' ? 'var(--mantine-color-red-4)' : m.note ? 'var(--afgc-mint)' : undefined;
                  return (
                    <Group key={m.name} gap={6} wrap="nowrap" justify="space-between" style={{ padding: '2px 0' }}>
                      <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
                        {m.note === 'direct' ? <IconTicket size={14} color="var(--afgc-mint)" /> : up ? <IconArrowUpRight size={14} color="var(--afgc-mint)" /> : <IconArrowDownRight size={14} color="var(--mantine-color-red-4)" />}
                        <Text size="sm" fw={600} truncate>
                          {m.name}
                        </Text>
                        <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                          {m.placement ? ordinal(m.placement) : ''}
                        </Text>
                      </Group>
                      <Text size="xs" style={{ whiteSpace: 'nowrap', color: tone }} c={tone ? undefined : 'dimmed'} className="num">
                        {m.note === 'direct'
                          ? 'took the spot'
                          : `${m.before} → ${m.now} pts${m.rankNow ? ` · ${m.rankBefore && m.rankBefore !== m.rankNow ? `${ordinal(m.rankBefore)} → ` : ''}${ordinal(m.rankNow)}` : ''}${m.note === 'in' ? ' · into a spot' : m.note === 'out' ? ' · out of a spot' : ''}`}
                      </Text>
                    </Group>
                  );
                })}
                {t.dropped.length > 0 && (
                  <Text size="xs" mt={4} style={{ color: 'var(--mantine-color-red-4)' }}>
                    Pushed out of a spot: {t.dropped.join(', ')}
                  </Text>
                )}
              </>
            )}
            {!t.last && t.leaders.length > 0 && (
              <Text size="sm" c="dimmed">
                {t.leaders.map((l) => `${l.name}${l.points ? ` ${l.points}` : ''}`).join(' · ')}
              </Text>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}

/* ───────────── registration deadlines ───────────── */

interface Deadline {
  tournamentId: number;
  name: string;
  startAt: number;
  url: string;
  timezone: string | null;
  tours: Array<{ circuit: string; tier: string; game: string }>;
  closesAt: number | null;
  closesFrom: 'you' | 'startgg' | '';
  open: boolean | null;
  priceAt: number | null;
  priceText: string;
  custom: boolean;
}
const dlDay = (ts: number, zone?: string | null) => new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(zone ? { timeZone: zone } : {}) });
const dlIn = (ts: number) => {
  const d = (ts - Date.now() / 1000) / 86400;
  return d < 0 ? 'passed' : d < 1 ? 'today' : d < 2 ? 'tomorrow' : `in ${Math.floor(d)} days`;
};
const toInput = (ts: number | null) => (ts ? new Date(ts * 1000).toLocaleDateString('en-CA') : '');
const fromInput = (v: string) => (v ? Math.floor(new Date(`${v}T23:59:00`).getTime() / 1000) : null);
const shortTour = (c: string) => c.replace(/\s+20\d\d(\/20\d\d)?/, '').replace(/\s+-\s+.*$/, '');

/** The reminder post for one tournament: what closes or goes up, and the tour events there. */
function reminderLine(d: Deadline): string {
  const now = Date.now() / 1000;
  const parts: string[] = [];
  if (d.closesAt && d.closesAt > now) parts.push(`registration closes ${dlDay(d.closesAt, d.timezone)} (${dlIn(d.closesAt)})`);
  if (d.priceAt && d.priceAt > now) parts.push(`${d.priceText || 'the price goes up'} ${dlDay(d.priceAt, d.timezone)} (${dlIn(d.priceAt)})`);
  const tours = d.tours.map((t) => `${shortTour(t.circuit)}${t.tier ? ` ${t.tier}` : ''}${t.game ? ` (${t.game})` : ''}`).join(', ');
  return `⏰ ${d.name.replace(/\s+20\d\d$/, '')} · ${dlDay(d.startAt, d.timezone)}\n${parts.join(' · ') || 'registration is open'}\n${tours}${d.url ? `\n${d.url.replace(/\/details$/, '/register')}` : ''}`;
}

/** Tour events whose registration closes or goes up in price soon, with a reminder post. */
function Deadlines() {
  const [tick, setTick] = useState(0);
  const force = useRef(false);
  const q = useQuery(() => {
    const f = force.current;
    force.current = false;
    return (window as any).afgc.invoke('circuit:deadlines', f) as Promise<Deadline[]>;
  }, [tick], ['tournaments']);
  const now = Date.now() / 1000;
  const list = useMemo(() => {
    const soonest = (d: Deadline) => Math.min(...[d.closesAt, d.priceAt].filter((x): x is number => !!x && x > now), Infinity);
    return [...(q.data || [])].filter((d) => !(d.closesAt && d.closesAt < now && !(d.priceAt && d.priceAt > now) && d.open !== true)).sort((a, b) => soonest(a) - soonest(b) || a.startAt - b.startAt);
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!q.data?.length) return null;
  const soon = list.filter((d) => [d.closesAt, d.priceAt].some((x) => !!x && x > now && x < now + 14 * 86400));
  const copy = (text: string, what: string) =>
    void navigator.clipboard
      .writeText(text)
      .then(() => notifyOk(`${what} on your clipboard.`, 'Copied'))
      .catch(notifyError);
  const save = (d: Deadline, patch: Record<string, unknown>) =>
    void ((window as any).afgc.invoke('circuit:setDeadline', d.tournamentId, patch) as Promise<void>).then(() => setTick((n) => n + 1)).catch(notifyError);
  return (
    <div style={{ marginBottom: 'var(--mantine-spacing-lg)' }}>
      <Panel
        title="Registration deadlines"
        actions={
          <Group gap={6}>
            <Tooltip label="Read the closing dates from start.gg again">
              <ActionIcon
                variant="subtle"
                loading={q.loading}
                onClick={() => {
                  force.current = true;
                  setTick((n) => n + 1);
                }}
              >
                <IconRefresh size={15} />
              </ActionIcon>
            </Tooltip>
            <Button size="compact-sm" variant="light" leftSection={<IconCopy size={13} />} disabled={!soon.length} onClick={() => copy(`Registration reminders for tour events:\n\n${soon.map(reminderLine).join('\n\n')}`, 'The reminder post is')}>
              Copy reminders ({soon.length} in the next 2 weeks)
            </Button>
          </Group>
        }
      >
        <Text size="xs" c="dimmed" mb={8}>
          Tour events still to come. Closing dates come from start.gg; it doesn't publish price increases, so add those with the pencil.
        </Text>
        {list.slice(0, 10).map((d) => {
          const closing = d.closesAt && d.closesAt > now;
          const urgent = [d.closesAt, d.priceAt].some((x) => !!x && x > now && x < now + 4 * 86400);
          return (
            <Group key={d.tournamentId} gap={10} wrap="nowrap" justify="space-between" style={{ padding: '6px 0', borderTop: '1px solid var(--afgc-line-soft, #2a3350)' }}>
              <div style={{ minWidth: 0, flex: 1 }}>
                <Group gap={8} wrap="nowrap">
                  <Text size="sm" fw={600} truncate>
                    {d.name}
                  </Text>
                  <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                    {dlDay(d.startAt, d.timezone)}
                  </Text>
                </Group>
                <Text size="xs" c="dimmed" truncate>
                  {d.tours.map((t) => `${shortTour(t.circuit)}${t.tier ? ` ${t.tier}` : ''}${t.game ? ` (${t.game})` : ''}`).join(' · ')}
                </Text>
              </div>
              <div style={{ textAlign: 'right', flexShrink: 0 }}>
                <Text size="sm" fw={600} c={urgent ? 'yellow' : undefined}>
                  {closing ? `Closes ${dlDay(d.closesAt!, d.timezone)} · ${dlIn(d.closesAt!)}` : d.closesAt ? 'Registration closed' : d.custom ? 'No start.gg page yet' : d.open === false ? 'Registration not open yet' : 'No closing date on start.gg'}
                  {d.closesFrom === 'you' ? ' (yours)' : ''}
                </Text>
                {d.priceAt && d.priceAt > now && (
                  <Text size="xs" c="yellow">
                    {d.priceText || 'Price goes up'} {dlDay(d.priceAt, d.timezone)} · {dlIn(d.priceAt)}
                  </Text>
                )}
              </div>
              <Group gap={2} wrap="nowrap">
                <DeadlineEdit d={d} onSave={(patch) => save(d, patch)} />
                <Tooltip label="Copy a reminder post for this event">
                  <ActionIcon variant="subtle" onClick={() => copy(reminderLine(d), 'The reminder is')}>
                    <IconCopy size={15} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            </Group>
          );
        })}
      </Panel>
    </div>
  );
}

function DeadlineEdit({ d, onSave }: { d: Deadline; onSave: (patch: Record<string, unknown>) => void }) {
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState(toInput(d.priceAt));
  const [text, setText] = useState(d.priceText);
  const [closes, setCloses] = useState(d.closesFrom === 'you' ? toInput(d.closesAt) : '');
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-end" withArrow trapFocus>
      <Popover.Target>
        <Tooltip label="Add a price increase, or your own closing date">
          <ActionIcon variant="subtle" onClick={() => setOpen((o) => !o)}>
            <IconPencil size={15} />
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap={8} w={260}>
          <TextInput size="xs" type="date" label="Price goes up on" value={price} onChange={(e) => setPrice(e.currentTarget.value)} />
          <TextInput size="xs" label="What it says" placeholder="the price goes up to $75" value={text} onChange={(e) => setText(e.currentTarget.value)} />
          <TextInput size="xs" type="date" label="Registration closes (only if start.gg has it wrong or empty)" value={closes} onChange={(e) => setCloses(e.currentTarget.value)} />
          <Button
            size="xs"
            onClick={() => {
              onSave({ priceAt: fromInput(price), priceText: text.trim(), closesAt: fromInput(closes) });
              setOpen(false);
            }}
          >
            Save
          </Button>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

/** Straight to the graphic you came to make. */
function MakeGraphic() {
  const app = useApp();
  const items: Array<[string, string]> = [
    ['Top 8', 'top8'],
    ['Upcoming event', 'upcoming'],
    ['This weekend', 'weekend'],
    ['Leaderboard', 'leaderboard'],
    ['Road to…', 'road'],
  ];
  return (
    <Group gap={8} mb="lg" wrap="wrap">
      <Group gap={6} wrap="nowrap">
        <IconPhoto size={16} color="var(--mantine-color-dimmed)" />
        <Text size="sm" c="dimmed">
          Make a graphic:
        </Text>
      </Group>
      {items.map(([label, section]) => (
        <Button key={section} size="compact-sm" variant="default" onClick={() => app.go('graphics', { section })}>
          {label}
        </Button>
      ))}
    </Group>
  );
}

export default function Dashboard() {
  const app = useApp();
  const a = useActions();
  const overview = useQuery(() => api.dashboard.overview(), [], ['tournaments', 'games', 'rankings', 'players', 'settings']);
  const tournaments = useQuery(() => api.tournaments.list({}), [], ['tournaments']);
  const d = overview.data;
  const now = new Date();

  if (!d) return overview.error ? <EmptyState title="Couldn’t load the dashboard">{overview.error}</EmptyState> : <Loader />;

  const needsUpdate = d.attention.some((x) => x.kind === 'needs-results' || x.kind === 'missing-standings');
  return (
    <>
      <Group justify="space-between" align="flex-end" mb="lg" wrap="nowrap">
        <div>
          <Text c="dimmed" size="sm">
            {now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}
          </Text>
          <Text className="display" fw={650} style={{ fontSize: 30, lineHeight: 1.15 }}>
            {d.live.length ? `${d.live.length} tournament${d.live.length > 1 ? 's' : ''} running right now` : d.upcoming.length ? `Next up: ${d.upcoming[0].name}` : 'Quiet week'}
          </Text>
          <Text size="xs" c="dimmed" mt={4} className="num">
            {num(d.counts.tournaments)} tournaments · {num(d.counts.events)} events · {num(d.counts.players)} players · {num(d.counts.sets)} sets · {num(d.counts.trackedGames)} games
            {d.ratingsComputedAt ? ` · rankings updated ${relative(d.ratingsComputedAt)}` : ''}
          </Text>
        </div>
        <Group gap="xs" wrap="nowrap">
          <Button variant="default" leftSection={<IconRadar2 size={16} />} onClick={() => a.openImport({ tab: 'discover' })}>
            Find new events
          </Button>
          <Button variant={needsUpdate ? 'filled' : 'default'} leftSection={<IconRefresh size={16} />} onClick={a.updateResults}>
            Update results
          </Button>
        </Group>
      </Group>

      <MakeGraphic />

      <div style={{ marginBottom: 'var(--mantine-spacing-lg)' }}>
        <Tours />
      </div>

      <Deadlines />

      <Grid gutter="lg" mb="lg">
        <Grid.Col span={{ base: 12, lg: 5 }}>
          <Stack gap="lg">
            <Panel title="Needs your attention" tone={d.attention.length ? 'action' : undefined}>
              {d.attention.length === 0 ? (
                <Group gap="sm" py="sm" wrap="nowrap">
                  <IconCircleCheck size={22} color="var(--afgc-mint)" style={{ flexShrink: 0 }} />
                  <div>
                    <Text fw={600}>All caught up</Text>
                    <Text size="sm" c="dimmed">
                      Every finished tournament has final results and rankings are current.
                    </Text>
                  </div>
                </Group>
              ) : (
                d.attention.map((item) => <AttentionRow key={item.kind} item={item} />)
              )}
            </Panel>

            <TopOfTheWorld />
          </Stack>
        </Grid.Col>

        <Grid.Col span={{ base: 12, lg: 7 }}>
          <Panel
            title={d.live.length ? 'Live now and coming up' : 'Coming up'}
            tone="info"
            actions={
              <Button size="compact-sm" variant="subtle" onClick={() => app.go('tournaments', { status: 'upcoming' })}>
                All upcoming
              </Button>
            }
          >
            {d.live.length + d.upcoming.length === 0 ? (
              <EmptyState title="Nothing scheduled" action={<Button size="xs" onClick={() => a.openImport({ tab: 'discover' })}>Find events on start.gg</Button>}>
                Find upcoming events for the games you track and add them in one go.
              </EmptyState>
            ) : (
              <Stack gap={0}>
                {d.live.map((t) => (
                  <TournamentLine key={t.tournamentId} t={t} />
                ))}
                {d.upcoming.slice(0, Math.max(4, 10 - d.live.length)).map((t) => (
                  <TournamentLine key={t.tournamentId} t={t} />
                ))}
              </Stack>
            )}
          </Panel>
        </Grid.Col>
      </Grid>

      <div style={{ marginBottom: 'var(--mantine-spacing-lg)' }}>
        <ThisWeek />
      </div>

      <Calendar tournaments={tournaments.data?.rows || []} />
    </>
  );
}
