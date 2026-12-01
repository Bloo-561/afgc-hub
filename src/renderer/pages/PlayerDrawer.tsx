// src/renderer/pages/PlayerDrawer.tsx
//
// The player card. Opens from anywhere (rankings, standings, search…).
import { useEffect, useMemo, useState } from 'react';
import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Divider,
  Drawer,
  Group,
  Loader,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { IconBrandX, IconExternalLink, IconGitMerge, IconRefresh, IconSwords } from '@tabler/icons-react';
import type { HeadToHead, PlayerProfile, PlayerRatingDetail, RankingRow } from '../../shared/api';
import { api } from '../lib/api';
import { useDebounced, useQuery } from '../lib/hooks';
import { formatDate, formatShortDate, num, ordinal, pct, relative } from '../lib/format';
import { COUNTRIES, findCountry } from '../lib/countries';
import { notifyError, notifyOk, useApp } from '../lib/app-context';
import { CountryChip, EmptyState, LiquipediaCredit, PlayerName, RankNumeral, Sparkline, Stat } from '../components/ui';

/* ───────────── overview for one game ───────────── */

function RatingOverview({ detail, onOpenPlayer }: { detail: PlayerRatingDetail; onOpenPlayer: (d: string) => void }) {
  const p = detail.player;
  const history = detail.history;
  const first = history[0];
  return (
    <Stack gap="lg">
      <SimpleGrid cols={4} spacing="lg">
        <Stat
          label="World rank"
          value={p.worldRank ? `#${p.worldRank}` : 'Unranked'}
          hint={p.regionRank && p.region ? `#${p.regionRank} in ${p.region}${p.regionInferred ? ' (estimated)' : ''}` : undefined}
        />
        <Stat label="Proven score" value={Math.round(p.score)} hint={`${Math.round(p.rating)} ± ${Math.round(p.rd)}`} />
        <Stat label="Record" value={`${p.wins}–${p.losses}`} hint={`${pct(p.wins, p.sets)} of ${num(p.sets)} sets`} />
        <Stat label="Against the top 10" value={`${detail.vsTop10.wins}–${detail.vsTop10.losses}`} hint={`Top 50: ${detail.vsTop50.wins}–${detail.vsTop50.losses}`} />
      </SimpleGrid>

      <div>
        <Group justify="space-between" mb={6}>
          <Text fw={650} className="display">
            Rating over the last two years
          </Text>
          {first && (
            <Text size="xs" c="dimmed">
              Since {formatDate(first.at, { month: 'short', year: 'numeric' })}
            </Text>
          )}
        </Group>
        <Sparkline values={history.map((h) => h.rating)} band={history.map((h) => h.rd)} width={690} height={96} color="var(--afgc-azure)" />
        <Group gap="lg" mt={4}>
          {history.length > 1 && (
            <>
              <Text size="xs" c="dimmed">
                Peak {Math.max(...history.map((h) => h.rating))}
              </Text>
              {history.some((h) => h.rank) && (
                <Text size="xs" c="dimmed">
                  Best rank #{Math.min(...history.filter((h) => h.rank).map((h) => h.rank as number))}
                </Text>
              )}
            </>
          )}
        </Group>
      </div>

      <SimpleGrid cols={2} spacing="lg">
        <div>
          <Text fw={650} className="display" mb={6}>
            Best wins
          </Text>
          {detail.bestWins.length === 0 ? (
            <Text size="sm" c="dimmed">
              No wins over rated players in the last two years.
            </Text>
          ) : (
            <Stack gap={2}>
              {detail.bestWins.map((s) => (
                <button key={s.setId} className="row-button" onClick={() => onOpenPlayer(s.opponent.discriminator)}>
                  <RankNumeral rank={s.opponent.worldRank} size={18} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <PlayerName prefix={s.opponent.prefix} gamertag={s.opponent.gamertag} size={14} />
                    <Text size="xs" c="dimmed" className="truncate">
                      {s.tournamentName}, {formatShortDate(s.date)}
                    </Text>
                  </div>
                </button>
              ))}
            </Stack>
          )}
        </div>
        <div>
          <Text fw={650} className="display" mb={6}>
            Toughest opponents
          </Text>
          {detail.toughestOpponents.length === 0 ? (
            <Text size="sm" c="dimmed">
              Nobody has beaten them yet.
            </Text>
          ) : (
            <Stack gap={2}>
              {detail.toughestOpponents.map((o) => (
                <button key={o.discriminator} className="row-button" onClick={() => onOpenPlayer(o.discriminator)}>
                  <CountryChip country={o.country} />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <PlayerName prefix={o.prefix} gamertag={o.gamertag} size={14} />
                    <Text size="xs" c="dimmed">
                      {o.worldRank ? `#${o.worldRank} in the world` : 'Unranked'}
                    </Text>
                  </div>
                  <Text className="display num" fw={650} size="sm" c={o.wins >= o.losses ? 'mint.4' : 'burst.3'}>
                    {o.wins}–{o.losses}
                  </Text>
                </button>
              ))}
            </Stack>
          )}
        </div>
      </SimpleGrid>

      <div>
        <Text fw={650} className="display" mb={6}>
          Recent placings
        </Text>
        <Table verticalSpacing={5}>
          <Table.Tbody>
            {detail.results.slice(0, 12).map((r) => (
              <Table.Tr key={r.eventId}>
                <Table.Td w={70}>
                  <Text className="display num" fw={650} c={r.placement === 1 ? 'gold.4' : undefined}>
                    {ordinal(r.placement)}
                  </Text>
                </Table.Td>
                <Table.Td>
                  <Text size="sm" className="truncate" maw={380}>
                    {r.tournamentName}
                  </Text>
                  <Text size="xs" c="dimmed" className="truncate" maw={380}>
                    {r.eventName}
                    {r.online ? ' (online)' : ''}
                  </Text>
                </Table.Td>
                <Table.Td ta="right">
                  <Text size="xs" c="dimmed" className="num">
                    of {num(r.entrants)}
                  </Text>
                </Table.Td>
                <Table.Td ta="right" w={110}>
                  <Text size="xs" c="dimmed">
                    {formatShortDate(r.date)}
                  </Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
    </Stack>
  );
}

/* ───────────── head to head ───────────── */

function PlayerPicker({ gameId, onPick, exclude }: { gameId: number; onPick: (row: RankingRow) => void; exclude: string }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 200);
  const [rows, setRows] = useState<RankingRow[]>([]);
  useEffect(() => {
    let alive = true;
    api.rankings
      .list({ gameId, search: dq || undefined, includeUnranked: !!dq, pageSize: 12 })
      .then((p) => alive && setRows(p.rows.filter((r) => r.discriminator !== exclude)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [gameId, dq, exclude]);
  return (
    <Select
      searchable
      placeholder="Pick an opponent"
      searchValue={q}
      onSearchChange={setQ}
      data={rows.map((r) => ({ value: r.discriminator, label: `${r.prefix ? r.prefix + ' | ' : ''}${r.gamertag}${r.worldRank ? `  (#${r.worldRank})` : ''}` }))}
      filter={({ options }) => options}
      onChange={(v) => {
        const row = rows.find((r) => r.discriminator === v);
        if (row) onPick(row);
      }}
      nothingFoundMessage="No rated player matches"
      w={320}
    />
  );
}

function HeadToHeadView({ gameId, me }: { gameId: number; me: RankingRow }) {
  const [opp, setOpp] = useState<RankingRow | null>(null);
  const [h2h, setH2h] = useState<HeadToHead | null>(null);
  useEffect(() => {
    setH2h(null);
    if (!opp) return;
    api.rankings.headToHead(gameId, me.discriminator, opp.discriminator).then(setH2h).catch(notifyError);
  }, [gameId, me.discriminator, opp]);
  return (
    <Stack gap="md">
      <PlayerPicker gameId={gameId} onPick={setOpp} exclude={me.discriminator} />
      {!opp ? (
        <EmptyState icon={<IconSwords size={36} />} title="Pick someone to compare">
          See their record against each other, every set they played and who the ratings favour.
        </EmptyState>
      ) : !h2h ? (
        <Loader size="sm" />
      ) : (
        <>
          <div className="vs-split">
            <div className="vs-side p1">
              <Group gap={8}>
                <CountryChip country={me.country} inferred={me.homeCountry} />
                <PlayerName prefix={me.prefix} gamertag={me.gamertag} size={20} />
              </Group>
              <Text size="xs" c="dimmed" mt={4}>
                {me.worldRank ? `#${me.worldRank} in the world` : 'Unranked'}, rated {Math.round(me.rating)}
              </Text>
              <Text className="rank-num" style={{ fontSize: 44, color: '#fff', marginTop: 8 }}>
                {h2h.aWins}
              </Text>
            </div>
            <div className="vs-mark">VS</div>
            <div className="vs-side p2">
              <Group gap={8} justify="flex-end">
                <PlayerName prefix={opp.prefix} gamertag={opp.gamertag} size={20} />
                <CountryChip country={opp.country} inferred={opp.homeCountry} />
              </Group>
              <Text size="xs" c="dimmed" mt={4}>
                {opp.worldRank ? `#${opp.worldRank} in the world` : 'Unranked'}, rated {Math.round(opp.rating)}
              </Text>
              <Text className="rank-num" style={{ fontSize: 44, color: '#fff', marginTop: 8 }}>
                {h2h.bWins}
              </Text>
            </div>
          </div>
          {h2h.aWinProbability != null && (
            <div>
              <Group justify="space-between" mb={4}>
                <Text size="sm" fw={600} c="burst.3">
                  {Math.round(h2h.aWinProbability * 100)}%
                </Text>
                <Text size="xs" c="dimmed">
                  Chance to win their next set, based on ratings
                </Text>
                <Text size="sm" fw={600} c="azure.3">
                  {Math.round((1 - h2h.aWinProbability) * 100)}%
                </Text>
              </Group>
              <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden' }}>
                <div style={{ width: `${h2h.aWinProbability * 100}%`, background: 'var(--afgc-burst)' }} />
                <div style={{ flex: 1, background: 'var(--afgc-azure)' }} />
              </div>
            </div>
          )}
          {h2h.sets.length === 0 ? (
            <Text size="sm" c="dimmed">
              They haven’t played each other in any imported event.
            </Text>
          ) : (
            <Table verticalSpacing={6}>
              <Table.Tbody>
                {h2h.sets.map((s) => (
                  <Table.Tr key={s.setId} style={{ opacity: s.dq ? 0.5 : 1 }}>
                    <Table.Td w={36}>
                      <Badge color={s.winner === me.discriminator ? 'burst' : 'azure'} variant="filled" size="sm">
                        {s.dq ? 'DQ' : s.winner === me.discriminator ? 'W' : 'L'}
                      </Badge>
                    </Table.Td>
                    <Table.Td>
                      <Text size="sm">{s.tournamentName}</Text>
                      <Text size="xs" c="dimmed">
                        {s.round}
                      </Text>
                    </Table.Td>
                    <Table.Td>
                      <Text size="xs" c="dimmed" className="truncate" maw={220}>
                        {s.score}
                      </Text>
                    </Table.Td>
                    <Table.Td ta="right">
                      <Text size="xs" c="dimmed">
                        {formatShortDate(s.date)}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
        </>
      )}
    </Stack>
  );
}

/* ───────────── edit ───────────── */

function EditProfile({ profile, onSaved }: { profile: PlayerProfile; onSaved: (p: PlayerProfile) => void }) {
  const app = useApp();
  const [form, setForm] = useState(profile.overrides);
  const [saving, setSaving] = useState(false);
  const [mergeQuery, setMergeQuery] = useState('');
  const dMerge = useDebounced(mergeQuery, 200);
  const [mergeOptions, setMergeOptions] = useState<Array<{ value: string; label: string }>>([]);
  useEffect(() => setForm(profile.overrides), [profile]);
  useEffect(() => {
    if (dMerge.trim().length < 2) return setMergeOptions([]);
    api.players
      .list({ search: dMerge, pageSize: 15, sort: 'recent' })
      .then((p) =>
        setMergeOptions(
          p.rows
            .filter((r) => r.discriminator !== profile.discriminator)
            .map((r) => ({ value: r.discriminator, label: `${r.prefix ? r.prefix + ' | ' : ''}${r.gamertag}  (${r.events} events, ${r.discriminator})` }))
        )
      );
  }, [dMerge, profile.discriminator]);

  const field = (key: keyof typeof form, label: string, source: string) => (
    <TextInput
      label={label}
      placeholder={source || 'Not set on start.gg'}
      description={source ? `start.gg: ${source}` : undefined}
      value={form[key]}
      onChange={(e) => {
        const v = e.currentTarget.value;
        setForm((f) => ({ ...f, [key]: v }));
      }}
    />
  );

  const save = async () => {
    setSaving(true);
    try {
      const p = await api.players.update(profile.discriminator, form);
      if (p) onSaved(p);
      notifyOk('Saved. Rankings, circuits and Top 8 exports use these values.');
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };

  const merge = async (targetDisc: string) => {
    const target = mergeOptions.find((o) => o.value === targetDisc);
    const res = await app.confirm({
      title: 'Merge these accounts?',
      message: (
        <>
          All results, sets and character picks of <b>{profile.gamertag}</b> ({profile.discriminator}) move to <b>{target?.label}</b>, and this
          entry is removed. A backup is taken first.
        </>
      ),
      confirmLabel: 'Merge',
      danger: true,
    });
    if (!res.confirmed) return;
    try {
      const r = await api.players.merge(profile.discriminator, targetDisc);
      if (r.ok) {
        notifyOk(r.message);
        app.openPlayer(targetDisc);
      } else notifyError(r.message);
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Stack gap="md">
      <Text size="sm" c="dimmed">
        Overrides replace start.gg data everywhere in the app, including rankings, circuit exports and Top 8 graphics. Leave a field empty to
        use the start.gg value.
      </Text>
      <SimpleGrid cols={2}>
        {field('gamertag', 'Gamer tag', profile.source.gamertag)}
        {field('prefix', 'Sponsor / prefix', profile.source.prefix)}
        <Select
          label="Country"
          placeholder={profile.source.country || 'Not set on start.gg'}
          description={profile.source.country ? `start.gg: ${profile.source.country}` : undefined}
          data={COUNTRIES.map((c) => ({ value: c.name, label: c.name }))}
          value={form.country || null}
          onChange={(v) => setForm((f) => ({ ...f, country: v || '' }))}
          searchable
          clearable
        />
        {field('pronouns', 'Pronouns', profile.source.pronouns)}
        {field('twitter', 'X / Twitter', profile.source.twitter)}
        {field('bluesky', 'Bluesky', profile.source.bluesky)}
      </SimpleGrid>
      <Group justify="space-between">
        <Button
          variant="subtle"
          color="gray"
          onClick={async () => {
            const p = await api.players.clearOverrides(profile.discriminator);
            if (p) onSaved(p);
            notifyOk('Back to start.gg values');
          }}
        >
          Use start.gg values
        </Button>
        <Button onClick={save} loading={saving}>
          Save changes
        </Button>
      </Group>
      <Divider />
      <div>
        <Text fw={650} className="display">
          Same person, different account?
        </Text>
        <Text size="sm" c="dimmed" mb={8}>
          Merge this entry into the account that should keep everything.
        </Text>
        <Select
          searchable
          placeholder="Search for the other account"
          searchValue={mergeQuery}
          onSearchChange={setMergeQuery}
          data={mergeOptions}
          filter={({ options }) => options}
          onChange={(v) => v && merge(v)}
          leftSection={<IconGitMerge size={15} />}
          value={null}
        />
      </div>
    </Stack>
  );
}

/* ───────────── drawer ───────────── */

/* ───────────── Liquipedia identity ───────────── */

interface LpIdentity {
  page: string;
  url: string;
  match: 'startgg' | 'name' | 'manual';
  handle: string;
  name: string;
  localizedName: string;
  nationality: string;
  team: string;
  sponsor: string;
  status: string;
  earnings: number;
  games: string[];
  links: Record<string, string>;
  filled: string[];
}

const LINK_LABELS: Array<[string, string]> = [
  ['twitter', 'Twitter'],
  ['twitch', 'Twitch'],
  ['youtube', 'YouTube'],
  ['instagram', 'Instagram'],
  ['bilibili', 'Bilibili'],
  ['tiktok', 'TikTok'],
];

function LiquipediaCard({ discriminator, onChanged }: { discriminator: string; onChanged: () => void }) {
  const lp = useQuery(() => window.afgc.invoke<LpIdentity | null>('liquipedia:playerIdentity', discriminator), [discriminator], ['players']);
  const [linking, setLinking] = useState(false);
  const [page, setPage] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try {
      await fn();
      notifyOk(ok);
      setLinking(false);
      setPage('');
      lp.reload();
      onChanged();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };
  const d = lp.data;
  if (lp.loading && !d) return null;
  if (!d)
    return linking ? (
      <Group gap={6} mt="sm" wrap="nowrap">
        <TextInput
          size="xs"
          style={{ flex: 1, maxWidth: 380 }}
          placeholder="liquipedia.net/fighters/… or the page name"
          value={page}
          onChange={(e) => setPage(e.currentTarget.value)}
          onKeyDown={(e) => e.key === 'Enter' && page.trim() && void run(() => window.afgc.invoke('liquipedia:linkPlayer', discriminator, page.trim()), 'Linked to Liquipedia')}
        />
        <Button size="xs" loading={busy} disabled={!page.trim()} onClick={() => void run(() => window.afgc.invoke('liquipedia:linkPlayer', discriminator, page.trim()), 'Linked to Liquipedia')}>
          Link
        </Button>
        <Button size="xs" variant="subtle" color="gray" onClick={() => setLinking(false)}>
          Cancel
        </Button>
      </Group>
    ) : (
      <Anchor size="xs" c="dimmed" mt={8} display="inline-block" onClick={() => setLinking(true)}>
        Link a Liquipedia page…
      </Anchor>
    );
  const socials = LINK_LABELS.filter(([k]) => d.links[k]);
  return (
    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, background: 'rgba(0,0,0,0.18)', border: '1px solid var(--afgc-line-soft)' }}>
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Group gap={8} wrap="wrap">
            <Text size="sm" fw={650}>
              {d.name || d.handle}
              {d.localizedName && d.localizedName !== d.name ? <Text span size="sm" c="dimmed"> ({d.localizedName})</Text> : null}
            </Text>
            {d.team && (
              <Badge size="sm" variant="light" color="azure">
                {d.team}
              </Badge>
            )}
            {d.sponsor && d.sponsor !== d.team && (
              <Badge size="sm" variant="light" color="gray">
                {d.sponsor}
              </Badge>
            )}
            {d.status && d.status !== 'Active' && (
              <Badge size="sm" variant="outline" color="gray">
                {d.status}
              </Badge>
            )}
          </Group>
          <Text size="xs" c="dimmed" mt={2}>
            {[d.nationality, d.earnings ? `$${num(Math.round(d.earnings))} earnings` : '', d.games.slice(0, 4).join(', ')].filter(Boolean).join(' · ')}
          </Text>
          <Group gap={10} mt={4}>
            <Anchor size="xs" onClick={() => api.app.openExternal(d.url)}>
              <Group gap={3}>
                Liquipedia <IconExternalLink size={12} />
              </Group>
            </Anchor>
            {socials.map(([k, label]) => (
              <Anchor key={k} size="xs" onClick={() => api.app.openExternal(d.links[k])}>
                {label}
              </Anchor>
            ))}
            <LiquipediaCredit url={d.url} />
          </Group>
          {d.filled.length > 0 && (
            <Text size="xs" c="dimmed" mt={4}>
              Filled from Liquipedia: {d.filled.join(' and ')} (start.gg had none).
            </Text>
          )}
        </div>
        <Stack gap={4} align="flex-end" style={{ flexShrink: 0 }}>
          <Badge size="xs" variant={d.match === 'name' ? 'outline' : 'light'} color={d.match === 'name' ? 'gold' : 'teal'}>
            {d.match === 'startgg' ? 'Linked by start.gg ID' : d.match === 'manual' ? 'Linked by you' : 'Matched by tag'}
          </Badge>
          <Group gap={4} wrap="nowrap">
            {d.match === 'name' && (
              <Button size="compact-xs" variant="light" color="teal" loading={busy} onClick={() => void run(() => window.afgc.invoke('liquipedia:confirmPlayer', discriminator), 'Liquipedia link confirmed')}>
                That’s them
              </Button>
            )}
            <Button size="compact-xs" variant="subtle" color="red" loading={busy} onClick={() => void run(() => window.afgc.invoke('liquipedia:unlinkPlayer', discriminator), 'Liquipedia link removed')}>
              Not them
            </Button>
          </Group>
        </Stack>
      </Group>
    </div>
  );
}

export function PlayerDrawer({ target, onClose }: { target: { discriminator: string; gameId?: number } | null; onClose: () => void }) {
  const app = useApp();
  const disc = target?.discriminator || null;
  const profile = useQuery(() => (disc ? api.players.profile(disc) : Promise.resolve(null)), [disc], ['players', 'rankings']);
  const [gameId, setGameId] = useState<number | null>(null);
  const [tab, setTab] = useState<string | null>('overview');
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    setTab('overview');
    setGameId(target?.gameId ?? null);
  }, [disc, target?.gameId]);
  useEffect(() => {
    if (!gameId && profile.data?.ratings.length) setGameId(profile.data.ratings[0].gameId);
  }, [profile.data, gameId]);

  const detail = useQuery(
    () => (disc && gameId ? api.rankings.player(gameId, disc) : Promise.resolve(null)),
    [disc, gameId],
    ['rankings']
  );
  const p = profile.data;
  const gameOptions = useMemo(() => (p?.ratings || []).map((r) => ({ value: String(r.gameId), label: r.gameName })), [p]);

  const refresh = async () => {
    if (!p) return;
    setRefreshing(true);
    try {
      const r = await api.players.refresh(p.discriminator);
      r.ok ? notifyOk(r.message) : notifyError(r.message);
      profile.reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <Drawer opened={!!target} onClose={onClose} size={780} padding={0} withCloseButton={false}>
      {!p ? (
        <Group p="xl" justify="center">
          {profile.loading ? <Loader /> : <Text c="dimmed">Player not found.</Text>}
        </Group>
      ) : (
        <Stack gap={0}>
          <div style={{ padding: '22px 26px 16px', borderBottom: '1px solid var(--afgc-line)', background: 'linear-gradient(100deg, rgba(255,79,121,0.14), transparent 55%)' }}>
            <Group justify="space-between" align="flex-start" wrap="nowrap">
              <div style={{ minWidth: 0 }}>
                <Group gap={10} wrap="nowrap">
                  <CountryChip country={p.country} inferred={detail.data?.player.homeCountry} />
                  <PlayerName prefix={p.prefix} gamertag={p.gamertag} size={30} />
                </Group>
                <Group gap="md" mt={6}>
                  {p.country && (
                    <Text size="sm" c="dimmed">
                      {findCountry(p.country)?.name || p.country}
                    </Text>
                  )}
                  {p.pronouns && (
                    <Text size="sm" c="dimmed">
                      {p.pronouns}
                    </Text>
                  )}
                  {p.twitter && (
                    <Anchor size="sm" onClick={() => api.app.openExternal(`https://x.com/${p.twitter.replace(/^@/, '')}`)}>
                      <Group gap={4}>
                        <IconBrandX size={14} />@{p.twitter.replace(/^@/, '')}
                      </Group>
                    </Anchor>
                  )}
                  {p.startggUrl && (
                    <Anchor size="sm" onClick={() => api.app.openExternal(p.startggUrl!)}>
                      <Group gap={4}>
                        start.gg <IconExternalLink size={13} />
                      </Group>
                    </Anchor>
                  )}
                </Group>
              </div>
              <Group gap={6} wrap="nowrap">
                {p.startggUrl && (
                  <Tooltip label={p.lastSynced ? `Profile updated ${relative(p.lastSynced)}` : 'Fetch name, sponsor and country from start.gg'}>
                    <ActionIcon variant="default" size="lg" onClick={refresh} loading={refreshing} aria-label="Refresh from start.gg">
                      <IconRefresh size={17} />
                    </ActionIcon>
                  </Tooltip>
                )}
                <Button variant="subtle" color="gray" onClick={onClose}>
                  Close
                </Button>
              </Group>
            </Group>
            <LiquipediaCard discriminator={p.discriminator} onChanged={profile.reload} />
            {gameOptions.length > 1 && (
              <Select mt="md" w={340} data={gameOptions} value={gameId ? String(gameId) : null} onChange={(v) => v && setGameId(Number(v))} allowDeselect={false} />
            )}
          </div>

          <Tabs value={tab} onChange={setTab} keepMounted={false}>
            <Tabs.List px="lg" pt={6}>
              <Tabs.Tab value="overview">Overview</Tabs.Tab>
              <Tabs.Tab value="h2h">Head-to-head</Tabs.Tab>
              <Tabs.Tab value="results">All results</Tabs.Tab>
              <Tabs.Tab value="edit">Edit</Tabs.Tab>
            </Tabs.List>
            <div style={{ padding: '18px 26px 30px' }}>
              <Tabs.Panel value="overview">
                {!gameId || (!detail.loading && !detail.data) ? (
                  <EmptyState title="No rating yet">This player has no rated sets in a tracked game.</EmptyState>
                ) : !detail.data ? (
                  <Loader size="sm" />
                ) : (
                  <RatingOverview detail={detail.data} onOpenPlayer={(d) => app.openPlayer(d, gameId)} />
                )}
              </Tabs.Panel>
              <Tabs.Panel value="h2h">
                {detail.data && gameId ? <HeadToHeadView gameId={gameId} me={detail.data.player} /> : <Text c="dimmed">No rated games.</Text>}
              </Tabs.Panel>
              <Tabs.Panel value="results">
                <Table verticalSpacing={5}>
                  <Table.Tbody>
                    {p.results.map((r) => (
                      <Table.Tr key={r.eventId} style={{ cursor: 'pointer' }} onClick={() => app.openTournament(r.tournamentId)}>
                        <Table.Td w={64}>
                          <Text className="display num" fw={650} c={r.placement === 1 ? 'gold.4' : undefined}>
                            {ordinal(r.placement)}
                          </Text>
                        </Table.Td>
                        <Table.Td>
                          <Text size="sm">{r.tournamentName}</Text>
                          <Text size="xs" c="dimmed">
                            {r.gameName || r.eventName}
                          </Text>
                        </Table.Td>
                        <Table.Td ta="right">
                          <Text size="xs" c="dimmed">
                            of {num(r.entrants)}
                          </Text>
                        </Table.Td>
                        <Table.Td ta="right" w={110}>
                          <Text size="xs" c="dimmed">
                            {formatShortDate(r.date)}
                          </Text>
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Tabs.Panel>
              <Tabs.Panel value="edit">
                <EditProfile profile={p} onSaved={() => profile.reload()} />
              </Tabs.Panel>
            </div>
          </Tabs>
        </Stack>
      )}
    </Drawer>
  );
}
