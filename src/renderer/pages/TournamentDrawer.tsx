// src/renderer/pages/TournamentDrawer.tsx
//
// One tournament: what it is, its events, and everything you can do to it.
// Opens from anywhere via app.openTournament(id).
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Anchor, Badge, Button, Drawer, Group, Loader, Menu, Modal, SegmentedControl, Select, Stack, Text, Tooltip } from '@mantine/core';
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconCheck,
  IconDeviceGamepad2,
  IconDotsVertical,
  IconExternalLink,
  IconListNumbers,
  IconMapPin,
  IconPencil,
  IconRefresh,
  IconStairs,
  IconSwords,
  IconTrash,
  IconTrophy,
  IconUsers,
  IconWorld,
} from '@tabler/icons-react';
import type { EventRow, GameRow, TournamentDetail } from '../../shared/api';
import { api } from '../lib/api';
import { useQuery } from '../lib/hooks';
import { formatDate, num, plural } from '../lib/format';
import { REGIONS } from '../lib/countries';
import { notifyError, notifyInfo, notifyOk, useApp } from '../lib/app-context';
import { LiquipediaCredit, EmptyState, PlayerName, StatusBadge } from '../components/ui';
import { AddEventToCircuitDialog } from '../legacy/AddEventToCircuitDialog';
import { EditCustomEventDialog } from '../legacy/EditCustomEventDialog';
import { StandingsModal } from './tournaments/StandingsModal';
import { SetsModal } from './tournaments/SetsModal';
import { SeedModal } from './tournaments/SeedResults';
import { GameChip, Z_DRAWER, Z_OVER_DRAWER, gameOptions, locationText, useEscapeToClose, useTrackedGames } from './tournaments/shared';
import '../styles/tournaments.css';

const AUTO = '__auto';

type EventModal = 'standings' | 'sets' | 'seed' | 'game' | 'tier';
type Legacy = { kind: 'circuit' | 'standings'; event: EventRow } | null;

function dateLine(t: TournamentDetail): string {
  if (!t.startAt) return 'Date TBA';
  const start = formatDate(t.startAt, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const sameDay = !t.endAt || t.endAt - t.startAt < 20 * 3600 || new Date(t.startAt * 1000).toDateString() === new Date(t.endAt * 1000).toDateString();
  return sameDay ? start : `${start} – ${formatDate(t.endAt, { weekday: 'short', month: 'short', day: 'numeric' })}`;
}

function unknownGame(e: EventRow): boolean {
  return !e.gameId || !e.gameName || e.gameStatus === 'placeholder';
}

/* ───────────── one event ───────────── */

function EventCard({
  t,
  e,
  abbr,
  onOpen,
  onLegacy,
  onChanged,
}: {
  t: TournamentDetail;
  e: EventRow;
  abbr: string | null;
  onOpen: (kind: EventModal, e: EventRow) => void;
  onLegacy: (l: Legacy) => void;
  onChanged: () => void;
}) {
  const app = useApp();
  const upcoming = t.status === 'upcoming';
  const unknown = unknownGame(e);
  const pending = !unknown && e.gameStatus === 'pending';
  const missing = !unknown && !pending && !upcoming && !e.isCustom && e.standingsCount === 0;
  // Seeding helps before brackets run: upcoming, or live events without results yet.
  const canSeed = !!e.url && !e.isCustom && (upcoming || t.status === 'live') && e.standingsCount === 0;
  const hasSets = e.setsCount + e.dqCount > 0;

  const refresh = async () => {
    try {
      await api.importer.refreshEvent(e.eventId);
      notifyInfo('Pulling this event from start.gg in the background. Progress is in Tasks.', `Refreshing ${e.name}`);
    } catch (err) {
      notifyError(err);
    }
  };
  const remove = async () => {
    const { confirmed } = await app.confirm({
      title: `Delete ${e.name}?`,
      message: (
        <>
          This removes the event with its {plural(e.standingsCount, 'placing')} and {plural(e.setsCount + e.dqCount, 'set')} from your database. Rankings
          pick up the change on their next rebuild.
          {!e.isCustom && ' You can import it again from start.gg later.'}
        </>
      ),
      confirmLabel: 'Delete event',
      danger: true,
    });
    if (!confirmed) return;
    try {
      const r = await api.tournaments.removeEvent(e.eventId);
      notifyOk(r.message);
      onChanged();
    } catch (err) {
      notifyError(err);
    }
  };

  return (
    <div className="t-event" data-warning={unknown || pending || missing}>
      <Group justify="space-between" wrap="nowrap" align="flex-start" gap="md">
        <div style={{ minWidth: 0, flex: 1 }}>
          <Group gap={8} wrap="nowrap">
            <Text fw={650} size="sm" className="truncate" title={e.name}>
              {e.name}
            </Text>
            {unknown ? (
              <GameChip tone="gold" title="start.gg didn’t say which game this is">
                Unknown game
              </GameChip>
            ) : (
              <GameChip title={e.gameName || undefined}>{abbr || e.gameName}</GameChip>
            )}
            {e.isCustom && (
              <Badge size="xs" color="gray" variant="outline" style={{ flexShrink: 0 }}>
                Custom
              </Badge>
            )}
            {(e.tier || e.tierType) && (
              <Tooltip label={tierTooltip(e)} multiline w={260}>
                <Badge
                  size="xs"
                  color={e.tierType === 'Showmatch' ? 'gray' : e.tierManual || e.typeManual ? 'gold' : 'azure'}
                  variant={e.tierManual || e.typeManual ? 'outline' : 'light'}
                  style={{ flexShrink: 0, cursor: 'pointer' }}
                  onClick={() => onOpen('tier', e)}
                >
                  {[e.tier && e.tier !== '—' ? `Tier ${e.tier}` : e.tier === '—' ? 'Untiered' : '', e.tierType].filter(Boolean).join(' · ')}
                </Badge>
              </Tooltip>
            )}
            {e.fromTournament && (
              <Tooltip label={`From ${e.fromTournament.name}, the side events tournament on start.gg`} multiline w={240}>
                <Badge size="xs" color="violet" variant="light" style={{ flexShrink: 0 }}>
                  Side event
                </Badge>
              </Tooltip>
            )}
          </Group>
          <div className="t-event-stats">
            {e.entrants ? (
              <span>
                <b>{num(e.entrants)}</b> entrants
              </span>
            ) : (
              <span>{upcoming ? 'No entrants yet' : 'Entrant count unknown'}</span>
            )}
            {e.standingsCount > 0 && (
              <span>
                <b>{num(e.standingsCount)}</b> placings
              </span>
            )}
            {e.setsCount > 0 && (
              <span>
                <b>{num(e.setsCount)}</b> sets
              </span>
            )}
            {e.dqCount > 0 && (
              <span>
                <b>{num(e.dqCount)}</b> {e.dqCount === 1 ? 'DQ' : 'DQs'}
              </span>
            )}
          </div>
        </div>

        {e.winner && (
          <Tooltip label="Winner">
            <div className="t-winner">
              <IconTrophy size={15} color="var(--afgc-gold)" />
              <PlayerName gamertag={e.winner.gamertag} size={15} onClick={() => app.openPlayer(e.winner!.discriminator, e.gameId ?? undefined)} />
            </div>
          </Tooltip>
        )}

        <Group gap={2} wrap="nowrap" style={{ flexShrink: 0 }}>
          {canSeed ? (
            <Button size="compact-sm" variant="light" color="azure" leftSection={<IconListNumbers size={14} />} onClick={() => onOpen('seed', e)}>
              Seed by rating
            </Button>
          ) : (
            <>
              <Button size="compact-sm" variant="subtle" color="gray" onClick={() => onOpen('standings', e)} disabled={!e.standingsCount}>
                Standings
              </Button>
              <Button size="compact-sm" variant="subtle" color="gray" onClick={() => onOpen('sets', e)} disabled={!hasSets}>
                Sets
              </Button>
            </>
          )}
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label={`More for ${e.name}`}>
                <IconDotsVertical size={16} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<IconListNumbers size={15} />} disabled={!e.standingsCount} onClick={() => onOpen('standings', e)}>
                View standings
              </Menu.Item>
              <Menu.Item leftSection={<IconSwords size={15} />} disabled={!hasSets} onClick={() => onOpen('sets', e)}>
                View sets
              </Menu.Item>
              {!!e.url && !e.isCustom && (
                <Menu.Item leftSection={<IconUsers size={15} />} onClick={() => onOpen('seed', e)}>
                  Seed by rating
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Item leftSection={<IconTrophy size={15} />} disabled={!e.gameId} onClick={() => onLegacy({ kind: 'circuit', event: e })}>
                Add to circuit
              </Menu.Item>
              {e.isCustom && (
                <Menu.Item leftSection={<IconPencil size={15} />} onClick={() => onLegacy({ kind: 'standings', event: e })}>
                  Edit standings
                </Menu.Item>
              )}
              <Menu.Item leftSection={<IconDeviceGamepad2 size={15} />} onClick={() => onOpen('game', e)}>
                Change game
              </Menu.Item>
              <Menu.Item leftSection={<IconStairs size={15} />} onClick={() => onOpen('tier', e)}>
                Set tier…
              </Menu.Item>
              {!e.isCustom && (
                <Menu.Item leftSection={<IconRefresh size={15} />} onClick={refresh}>
                  Refresh this event
                </Menu.Item>
              )}
              {e.url && (
                <Menu.Item leftSection={<IconExternalLink size={15} />} onClick={() => api.app.openExternal(e.url!)}>
                  Open on start.gg
                </Menu.Item>
              )}
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<IconTrash size={15} />} onClick={remove}>
                Delete event
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </Group>

      {unknown && (
        <div className="t-event-note">
          <IconAlertTriangle size={15} color="var(--afgc-gold)" />
          <Text size="xs" style={{ flex: 1 }}>
            start.gg didn’t say which game this is{e.gameName ? ` (it says “${e.gameName}”)` : ''}, so it doesn’t count toward any ranking.
          </Text>
          <Button size="compact-xs" variant="light" color="gold" onClick={() => onOpen('game', e)}>
            Choose game
          </Button>
        </div>
      )}
      {pending && (
        <div className="t-event-note">
          <IconAlertTriangle size={15} color="var(--afgc-gold)" />
          <Text size="xs" style={{ flex: 1 }}>
            {e.gameName} isn’t tracked yet. Track it to rank this event, or block it to hide it for good.
          </Text>
          <Button size="compact-xs" variant="light" color="gold" onClick={() => app.go('games', { tab: 'pending' })}>
            Review games
          </Button>
        </div>
      )}
      {missing && (
        <div className="t-event-note">
          <IconAlertTriangle size={15} color="var(--afgc-gold)" />
          <Text size="xs" style={{ flex: 1 }}>
            No results imported yet.
          </Text>
          <Button size="compact-xs" variant="light" color="gold" leftSection={<IconRefresh size={13} />} onClick={refresh}>
            Refresh
          </Button>
        </div>
      )}
      {e.isCustom && e.standingsCount === 0 && (
        <div className="t-event-note">
          <IconPencil size={15} color="var(--afgc-dim)" />
          <Text size="xs" style={{ flex: 1 }}>
            No standings entered yet.
          </Text>
          <Button size="compact-xs" variant="light" onClick={() => onLegacy({ kind: 'standings', event: e })}>
            Edit standings
          </Button>
        </div>
      )}

      {e.circuits.length > 0 && (
        <Group gap={6} mt={8}>
          {e.circuits.map((c) => (
            <Badge key={c.circuitId} size="sm" color="azure" variant="light" leftSection={<IconTrophy size={11} />}>
              {c.name}
              {c.tier ? `, ${c.tier}` : ''}
            </Badge>
          ))}
        </Group>
      )}
    </div>
  );
}

/* ───────────── tier ───────────── */

function tierTooltip(e: EventRow): string {
  const parts: string[] = [];
  if (e.tier) parts.push(e.tierManual ? `Tier ${e.tier}, set by you (bracket strength says ${e.computedTier || 'nothing yet'}).` : `Tier ${e.tier} from bracket strength.`);
  if (e.lpTier) parts.push(`Tier ${e.lpTier} per Liquipedia (liquipedia.net/fighters, CC-BY-SA 3.0).`);
  if (e.tierType) parts.push(e.typeManual ? `${e.tierType || 'Normal event'}, set by you.` : `${e.tierType}.`);
  if (e.tierNote && !e.tierManual) parts.push(e.tierNote + '.');
  parts.push('Click to change.');
  return parts.join(' ');
}

const TIER_CHOICES = ['SP', 'P+', 'P', 'S+', 'S', 'A+', 'A', 'B+', 'B', 'C', 'D', '—'];
const TYPE_CHOICES = [
  { value: 'auto', label: 'Automatic' },
  { value: '', label: 'Normal' },
  { value: 'Weekly', label: 'Weekly' },
  { value: 'Monthly', label: 'Monthly' },
  { value: 'Showmatch', label: 'Exhibition' },
];

function TierModal({ event, opened, onClose, onSaved }: { event: EventRow | null; opened: boolean; onClose: () => void; onSaved: () => void }) {
  const [tier, setTier] = useState<string>('auto');
  const [type, setType] = useState<string>('auto');
  const [saving, setSaving] = useState(false);
  const marker = useRef<HTMLDivElement>(null);
  useEscapeToClose(marker, opened, onClose);
  useEffect(() => {
    if (!opened || !event) return;
    setTier(event.tierManual && event.tier ? event.tier : 'auto');
    setType(event.typeManual ? event.tierType ?? '' : 'auto');
  }, [opened, event]);
  const save = async () => {
    if (!event) return;
    setSaving(true);
    try {
      const r = await api.tournaments.setEventTier(event.eventId, tier === 'auto' ? null : tier, type === 'auto' ? null : type);
      notifyOk(`${r.message}. The ratings for this game are being updated.`);
      onSaved();
      onClose();
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={event ? `Tier for ${event.name}` : 'Tier'} centered zIndex={Z_OVER_DRAWER} closeOnEscape={false}>
      <div ref={marker} />
      <Stack gap="md">
        <Text size="sm" c="dimmed" style={{ lineHeight: 1.5 }}>
          Bracket strength says <b>{event?.computedTier ? `Tier ${event.computedTier}` : 'nothing yet'}</b>
          {event?.lpTier ? `, Liquipedia says Tier ${event.lpTier}` : ''}. What you set here wins over both, and Liquipedia syncs never change it.
          {event?.lpTier ? (
            <>
              {' '}
              <LiquipediaCredit what="Tier 1–3" />
            </>
          ) : null}
        </Text>
        <Select
          label="Tier"
          data={[{ value: 'auto', label: `Automatic${event?.computedTier ? ` (${event.computedTier})` : ''}` }, ...TIER_CHOICES.map((t) => ({ value: t, label: t === '—' ? 'Untiered (—)' : t }))]}
          value={tier}
          onChange={(v) => setTier(v || 'auto')}
          allowDeselect={false}
          comboboxProps={{ zIndex: Z_OVER_DRAWER + 1 }}
        />
        <div>
          <Text size="sm" fw={500} mb={4}>
            Type
          </Text>
          <SegmentedControl fullWidth size="xs" data={TYPE_CHOICES} value={type} onChange={setType} />
          <Text size="xs" c="dimmed" mt={6}>
            Weeklies count ×0.6 and monthlies ×0.8 in the rating and don’t put anyone on the world list on their own. Exhibitions aren’t rated.
          </Text>
        </div>
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving}>
            Save
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/* ───────────── change game ───────────── */

function ChangeGameModal({
  event,
  games,
  opened,
  onClose,
  onSaved,
}: {
  event: EventRow | null;
  games: GameRow[];
  opened: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const marker = useRef<HTMLDivElement>(null);
  useEscapeToClose(marker, opened, onClose);
  useEffect(() => {
    if (opened) setValue(event?.gameId && !unknownGame(event) ? String(event.gameId) : null);
  }, [opened, event]);
  const save = async () => {
    if (!event || !value) return;
    setSaving(true);
    try {
      const r = await api.tournaments.setEventGame(event.eventId, Number(value));
      notifyOk(r.message);
      onSaved();
      onClose();
    } catch (e) {
      notifyError(e);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={440}
      zIndex={Z_OVER_DRAWER}
      closeOnEscape={false}
      title={
        <Text className="display" fw={650} size="lg">
          Change game
        </Text>
      }
    >
      <Stack gap="md" ref={marker}>
        <Text size="sm" c="dimmed">
          Which game is <b style={{ color: 'var(--afgc-text)' }}>{event?.name}</b>? Its sets move to that game’s ranking.
        </Text>
        <Select
          data={gameOptions(games)}
          value={value}
          onChange={setValue}
          searchable
          placeholder="Pick a tracked game"
          nothingFoundMessage="No tracked game by that name"
          data-autofocus
          maxDropdownHeight={280}
        />
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} disabled={!value || (!!event && !unknownGame(event) && value === String(event.gameId))}>
            Save
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/* ───────────── drawer ───────────── */

/** Side tournaments: this one is part of another, holds others, or looks like it should be. */
function LinkStrip({ t, onChanged }: { t: TournamentDetail; onChanged: () => void }) {
  const app = useApp();
  const [picking, setPicking] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const candidates = useQuery(
    () => (picking ? api.tournaments.linkCandidates(t.tournamentId) : Promise.resolve([])),
    [picking, t.tournamentId]
  );
  const link = async (parentId: number | null, id = t.tournamentId) => {
    try {
      const r = await api.tournaments.link(id, parentId);
      r.ok ? notifyOk(r.message) : notifyError(new Error(r.message));
      setPicking(false);
      onChanged();
    } catch (e) {
      notifyError(e);
    }
  };
  const box: React.CSSProperties = { marginTop: 12, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--afgc-line-soft)', background: 'rgba(140,110,255,0.06)' };

  if (t.parent)
    return (
      <Group style={box} justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm">
          These are the side events of <b>{t.parent.name}</b>, and show up there.
        </Text>
        <Group gap={6} wrap="nowrap">
          <Button size="xs" variant="default" onClick={() => app.openTournament(t.parent!.id)}>
            Open {t.parent.name}
          </Button>
          <Button size="xs" variant="subtle" color="gray" onClick={() => void link(null)}>
            Unlink
          </Button>
        </Group>
      </Group>
    );
  if (t.sides?.length)
    return (
      <div style={box}>
        {t.sides.map((x) => (
          <Group key={x.id} justify="space-between" wrap="nowrap" gap="sm">
            <Text size="sm">
              Includes the side events from <b>{x.name}</b>
            </Text>
            <Button size="xs" variant="subtle" color="gray" onClick={() => void link(null, x.id)}>
              Unlink
            </Button>
          </Group>
        ))}
      </div>
    );
  if (t.isCustom) return null;
  if (t.suggestedParent && !picking)
    return (
      <Group style={box} justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm">
          This looks like the side events of <b>{t.suggestedParent.name}</b>.
        </Text>
        <Group gap={6} wrap="nowrap">
          <Button size="xs" onClick={() => void link(t.suggestedParent!.id)}>
            Make it part of {t.suggestedParent.name}
          </Button>
          <Button size="xs" variant="subtle" color="gray" onClick={() => setPicking(true)}>
            Pick another
          </Button>
        </Group>
      </Group>
    );
  if (t.suggestedSide && !picking)
    return (
      <Group style={box} justify="space-between" wrap="nowrap" gap="sm">
        <Text size="sm">
          <b>{t.suggestedSide.name}</b> looks like this tournament’s side events.
        </Text>
        <Group gap={6} wrap="nowrap">
          <Button size="xs" onClick={() => void link(t.tournamentId, t.suggestedSide!.id)}>
            Add its side events here
          </Button>
          <Button size="xs" variant="subtle" color="gray" onClick={() => setPicking(true)}>
            Pick another
          </Button>
        </Group>
      </Group>
    );
  if (!picking)
    return (
      <Anchor component="button" type="button" size="xs" mt={10} c="dimmed" onClick={() => setPicking(true)}>
        Link with its main tournament or side events…
      </Anchor>
    );
  return (
    <Group style={box} wrap="nowrap" gap="sm" align="flex-end">
      <Select
        size="xs"
        style={{ flex: 1 }}
        label="Linked tournament"
        description="The one with side or community in its name becomes the side events. Fix the roles in Tournaments → Side brackets."
        placeholder={candidates.loading ? 'Loading…' : 'Pick the other tournament'}
        data={(candidates.data || []).map((c) => ({ value: String(c.id), label: c.startAt ? `${c.name} · ${formatDate(c.startAt)}` : c.name }))}
        value={choice}
        onChange={setChoice}
        searchable
        comboboxProps={{ zIndex: Z_OVER_DRAWER }}
      />
      <Button size="xs" disabled={!choice} onClick={() => choice && void link(Number(choice))}>
        Link
      </Button>
      <Button size="xs" variant="subtle" color="gray" onClick={() => setPicking(false)}>
        Cancel
      </Button>
    </Group>
  );
}

export function TournamentDrawer({ tournamentId, onClose }: { tournamentId: number | null; onClose: () => void }) {
  const app = useApp();
  // Keep showing the last tournament while the drawer slides out.
  const lastId = useRef<number | null>(tournamentId);
  if (tournamentId) lastId.current = tournamentId;
  const shownId = lastId.current;
  const opened = !!tournamentId;
  const marker = useRef<HTMLDivElement>(null);

  // Fetch on every opening; listen for changes only while open.
  const detail = useQuery(
    () => (shownId && opened ? api.tournaments.get(shownId) : Promise.resolve(undefined)),
    [shownId, opened],
    opened ? ['tournaments', 'games', 'circuits'] : []
  );
  const lastDetail = useRef<TournamentDetail | null>(null);
  if (detail.data !== undefined) lastDetail.current = detail.data;
  const { games: tracked, all: allGames } = useTrackedGames(opened);
  const abbrById = useMemo(() => new Map(allGames.map((g) => [g.gameId, g.abbr || null])), [allGames]);

  const [modal, setModal] = useState<{ kind: EventModal; event: EventRow; key: number } | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [legacy, setLegacy] = useState<Legacy>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!opened) {
      setModalOpen(false);
      setLegacy(null);
    }
  }, [opened]);
  useEscapeToClose(marker, opened && !legacy, onClose);

  const t = lastDetail.current && lastDetail.current.tournamentId === shownId ? lastDetail.current : null;
  const missing = opened && !detail.loading && detail.data === null;

  const openModal = (kind: EventModal, event: EventRow) => {
    setModal((m) => ({ kind, event, key: (m?.key || 0) + 1 }));
    setModalOpen(true);
  };
  const closeModal = () => setModalOpen(false);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(null);
    }
  };

  const refresh = () =>
    run('refresh', async () => {
      await api.importer.refreshTournament(t!.tournamentId);
      notifyInfo('Pulling the latest from start.gg in the background. Progress is in Tasks.', `Refreshing ${t!.name}`);
    });
  const toggleFinal = () =>
    run('final', async () => {
      const r = await api.tournaments.setFinalized(t!.tournamentId, !t!.finalized);
      notifyOk(r.message);
      detail.reload();
    });
  const setRegion = (v: string | null) =>
    run('region', async () => {
      const r = await api.tournaments.setRegion(t!.tournamentId, !v || v === AUTO ? null : v);
      notifyOk(r.message);
      detail.reload();
    });
  const remove = async () => {
    if (!t) return;
    const { confirmed } = await app.confirm({
      title: `Delete ${t.name}?`,
      message: (
        <>
          This removes the tournament, its {plural(t.events.length, 'event')}, and all of their standings and sets from your database. Rankings pick up
          the change on their next rebuild.
          {t.isCustom ? ' Custom tournaments can’t be brought back.' : ' You can import it again from start.gg later.'}
        </>
      ),
      confirmLabel: 'Delete tournament',
      danger: true,
    });
    if (!confirmed) return;
    await run('delete', async () => {
      const r = await api.tournaments.remove(t.tournamentId);
      notifyOk(r.message);
      onClose();
    });
  };

  const regionOptions = [{ value: AUTO, label: 'Automatic' }, ...REGIONS.map((r) => ({ value: r, label: r })), { value: 'Online', label: 'Online' }];
  const regionValue = t && t.region && regionOptions.some((o) => o.value === t.region) ? t.region : AUTO;
  const totalEntrants = t ? t.events.reduce((sum, e) => sum + (e.entrants || 0), 0) : 0;

  return (
    <Drawer.Root opened={opened} onClose={onClose} position="right" size={760} padding={0} zIndex={Z_DRAWER} closeOnEscape={false}>
      <Drawer.Overlay backgroundOpacity={0.45} blur={2} />
      <Drawer.Content>
        <Drawer.Body>
          <div ref={marker}>
            {!t || missing ? (
              <Group p="xl" justify="center">
                {detail.error ? (
                  <Text c="red.4">{detail.error}</Text>
                ) : missing ? (
                  <Stack align="center" gap="sm">
                    <Text c="dimmed">This tournament is no longer in your database.</Text>
                    <Button variant="default" onClick={onClose}>
                      Close
                    </Button>
                  </Stack>
                ) : (
                  <Loader />
                )}
              </Group>
            ) : (
              <div className="t-drawer">
                <div className="t-drawer-head">
                  <Group justify="space-between" align="flex-start" wrap="nowrap" gap="md">
                    <div style={{ minWidth: 0 }}>
                      <Group gap={8} mb={6}>
                        <StatusBadge status={t.status} />
                        {t.isCustom && (
                          <Badge color="gray" variant="outline">
                            Custom
                          </Badge>
                        )}
                        <Text size="sm" c="dimmed">
                          {dateLine(t)}
                        </Text>
                      </Group>
                      <Text className="display" fw={650} style={{ fontSize: 28, lineHeight: 1.15 }}>
                        {t.name}
                      </Text>
                      <Group gap="lg" mt={8}>
                        <Group gap={6} wrap="nowrap">
                          {t.isOnline ? <IconWorld size={15} color="var(--afgc-dim)" /> : <IconMapPin size={15} color="var(--afgc-dim)" />}
                          <Text size="sm" c="dimmed">
                            {locationText(t)}
                          </Text>
                        </Group>
                        {(t.attendees || totalEntrants) > 0 && (
                          <Group gap={6} wrap="nowrap">
                            <IconUsers size={15} color="var(--afgc-dim)" />
                            <Text size="sm" c="dimmed">
                              {t.attendees ? `${num(t.attendees)} attendees` : `${num(totalEntrants)} entrants`}
                            </Text>
                          </Group>
                        )}
                        {t.url && (
                          <Anchor component="button" type="button" size="sm" onClick={() => api.app.openExternal(t.url!)}>
                            <Group gap={4} wrap="nowrap">
                              {t.isCustom ? 'Source' : 'start.gg'} <IconExternalLink size={13} />
                            </Group>
                          </Anchor>
                        )}
                      </Group>
                    </div>
                    <Button variant="subtle" color="gray" onClick={onClose} style={{ flexShrink: 0 }}>
                      Close
                    </Button>
                  </Group>

                  <Group gap="xs" mt="md" wrap="wrap">
                    {!t.isCustom && (
                      <Button
                        size="xs"
                        variant={t.status === 'needs-results' ? 'filled' : 'default'}
                        leftSection={<IconRefresh size={14} />}
                        loading={busy === 'refresh'}
                        onClick={refresh}
                      >
                        Refresh from start.gg
                      </Button>
                    )}
                    {!t.isCustom && (t.finalized || t.status !== 'upcoming') && (
                      <Tooltip
                        label={t.finalized ? 'Let Update results check start.gg for changes again' : 'Results are complete. Update results stops checking this one.'}
                        multiline
                        w={250}
                      >
                        <Button
                          size="xs"
                          variant="default"
                          leftSection={t.finalized ? <IconArrowBackUp size={14} /> : <IconCheck size={14} />}
                          loading={busy === 'final'}
                          onClick={toggleFinal}
                        >
                          {t.finalized ? 'Reopen' : 'Mark final'}
                        </Button>
                      </Tooltip>
                    )}
                    <Select
                      size="xs"
                      w={190}
                      data={regionOptions}
                      value={regionValue}
                      onChange={(v) => v && v !== regionValue && setRegion(v)}
                      allowDeselect={false}
                      disabled={busy === 'region'}
                      leftSection={<IconWorld size={14} />}
                      aria-label="Region"
                    />
                    <Button
                      size="xs"
                      variant="subtle"
                      color="red"
                      leftSection={<IconTrash size={14} />}
                      loading={busy === 'delete'}
                      onClick={remove}
                      style={{ marginLeft: 'auto' }}
                    >
                      Delete
                    </Button>
                  </Group>
                  <LinkStrip t={t} onChanged={detail.reload} />
                </div>

                <div className="t-drawer-body">
                  <Text className="display" fw={650} size="lg" mb="sm">
                    {t.events.length === 1 ? '1 event' : `${t.events.length} events`}
                  </Text>
                  {t.events.length === 0 ? (
                    <EmptyState
                      title="No events left"
                      action={
                        !t.isCustom ? (
                          <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={refresh}>
                            Refresh from start.gg
                          </Button>
                        ) : undefined
                      }
                    >
                      {t.isCustom
                        ? 'Every event of this tournament has been deleted.'
                        : 'Every event was deleted or belongs to a blocked game. Refreshing brings back the events of games you track.'}
                    </EmptyState>
                  ) : (
                    t.events.map((e) => (
                      <EventCard
                        key={e.eventId}
                        t={t}
                        e={e}
                        abbr={e.gameId ? abbrById.get(e.gameId) || null : null}
                        onOpen={openModal}
                        onLegacy={setLegacy}
                        onChanged={detail.reload}
                      />
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </Drawer.Body>
      </Drawer.Content>

      {/* The legacy dialogs are fixed overlays. They live here, outside the
          sliding panel, so they cover the whole window and still scroll. */}
      {t && legacy?.kind === 'circuit' && (
        <div className="legacy-skin">
          <AddEventToCircuitDialog
            isOpen
            onClose={() => setLegacy(null)}
            event={{
              event_id: legacy.event.eventId,
              name: legacy.event.name,
              game_id: legacy.event.gameId || 0,
              game_name: legacy.event.gameName || undefined,
              tournament_id: t.tournamentId,
            }}
            tournament={{ tournament_id: t.tournamentId, name: t.name }}
            onAdded={() => detail.reload()}
          />
        </div>
      )}
      {t && legacy?.kind === 'standings' && (
        <div className="legacy-skin">
          <EditCustomEventDialog
            isOpen
            onClose={() => setLegacy(null)}
            eventId={legacy.event.eventId}
            eventName={legacy.event.name}
            tournamentName={t.name}
            gameName={legacy.event.gameName || undefined}
            onSaved={() => detail.reload()}
          />
        </div>
      )}

      <StandingsModal
        event={modal?.kind === 'standings' ? modal.event : null}
        tournamentName={t?.name || ''}
        opened={modalOpen && modal?.kind === 'standings'}
        requestKey={modal?.key || 0}
        onClose={closeModal}
      />
      <SetsModal
        event={modal?.kind === 'sets' ? modal.event : null}
        tournamentName={t?.name || ''}
        opened={modalOpen && modal?.kind === 'sets'}
        requestKey={modal?.key || 0}
        onClose={closeModal}
      />
      <SeedModal url={modal?.kind === 'seed' ? modal.event.url : null} opened={modalOpen && modal?.kind === 'seed'} requestKey={modal?.key || 0} onClose={closeModal} />
      <ChangeGameModal
        event={modal?.kind === 'game' ? modal.event : null}
        games={tracked}
        opened={modalOpen && modal?.kind === 'game'}
        onClose={closeModal}
        onSaved={detail.reload}
      />
      <TierModal event={modal?.kind === 'tier' ? modal.event : null} opened={modalOpen && modal?.kind === 'tier'} onClose={closeModal} onSaved={detail.reload} />
    </Drawer.Root>
  );
}
