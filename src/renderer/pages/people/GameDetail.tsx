// src/renderer/pages/people/GameDetail.tsx
//
// Right-hand side of the Games page: everything about one game.
import { useEffect, useRef, useState } from 'react';
import { ActionIcon, Badge, Button, CloseButton, Group, Loader, Menu, Text, TextInput, Title, Tooltip, UnstyledButton } from '@mantine/core';
import {
  IconArrowMerge,
  IconArrowsSplit2,
  IconBan,
  IconChartBar,
  IconCheck,
  IconDots,
  IconPencil,
  IconPhotoDown,
  IconRefresh,
  IconRestore,
} from '@tabler/icons-react';
import type { GameDetail, GameRow, GameStatus } from '../../../shared/api';
import { api } from '../../lib/api';
import { formatShortDate, num, plural, relative } from '../../lib/format';
import { notifyError, notifyInfo, useApp } from '../../lib/app-context';
import { CountryChip, Panel, PlayerName, RankNumeral, Stat } from '../../components/ui';
import { GameLogo, gameShort, imageExt, notifyWithAction } from './helpers';
import { likelyDuplicates } from './MergeGameModal';

export interface GameActions {
  track(g: GameRow): void;
  block(g: GameRow): void;
  unblock(g: GameRow): void;
  merge(g: GameRow, targetId?: number): void;
  separate(alias: { gameId: number; name: string }, canonical: GameRow): void;
  select(gameId: number): void;
  openRankings(g: GameRow): void;
  saveAbbr(g: GameRow, abbr: string): Promise<void>;
  refresh(g: GameRow): Promise<void>;
}

const STATUS: Record<GameStatus, { label: string; color: string }> = {
  active: { label: 'Tracked', color: 'mint' },
  pending: { label: 'Needs review', color: 'gold' },
  blocked: { label: 'Blocked', color: 'red' },
  placeholder: { label: 'Placeholder', color: 'gray' },
};

/* ───────────── "not the same game" memory (per viewer, best effort) ───────────── */

const NOT_DUPES_KEY = 'afgc.games.notDuplicates';
function readNotDupes(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(NOT_DUPES_KEY) || '[]'));
  } catch {
    return new Set();
  }
}
function pairKey(a: number, b: number) {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}
function rememberNotDupe(a: number, b: number) {
  try {
    const s = readNotDupes();
    s.add(pairKey(a, b));
    localStorage.setItem(NOT_DUPES_KEY, JSON.stringify([...s]));
  } catch {
    /* storage unavailable: the hint just comes back next time */
  }
}

/* ───────────── pieces ───────────── */

function AbbrEditor({ value, onSave }: { value: string; onSave: (v: string) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    setEditing(false);
    setDraft(value);
  }, [value]);

  // Enter and blur can both ask to save; only the first one counts.
  const save = async () => {
    if (busy.current) return;
    const v = draft.trim();
    if (v === value.trim()) return setEditing(false);
    busy.current = true;
    setSaving(true);
    try {
      await onSave(v);
      setEditing(false);
    } catch {
      /* the error was shown; keep the field open */
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <TextInput
        size="xs"
        w={150}
        value={draft}
        maxLength={12}
        autoFocus
        placeholder="e.g. GGST"
        disabled={saving}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter') void save();
          if (e.key === 'Escape') {
            setDraft(value);
            setEditing(false);
          }
        }}
        aria-label="Short name"
      />
    );
  }
  return (
    <Tooltip label="Short name used in rankings, player cards and graphics. Click to edit.">
      <UnstyledButton onClick={() => setEditing(true)} className="abbr-edit" aria-label="Edit short name">
        <Group gap={5} wrap="nowrap">
          {value ? (
            <Text span className="display" fw={650} size="sm">
              {value}
            </Text>
          ) : (
            <Text span size="sm" c="dimmed">
              Add a short name
            </Text>
          )}
          <IconPencil size={13} color="var(--afgc-faint)" />
        </Group>
      </UnstyledButton>
    </Tooltip>
  );
}

function YearBars({ rows }: { rows: GameDetail['eventsByYear'] }) {
  const max = Math.max(1, ...rows.map((r) => r.events));
  return (
    <div className="year-bars">
      {rows.map((r) => (
        <div key={r.year} style={{ display: 'contents' }}>
          <Text size="sm" className="display num" c="dimmed">
            {r.year}
          </Text>
          <div className="year-bar-track" title={`${plural(r.events, 'event')}, ${plural(r.entrants, 'entrant')}`}>
            <div className="year-bar-fill" style={{ width: `${(r.events / max) * 100}%` }} />
          </div>
          <Text size="xs" className="num" style={{ whiteSpace: 'nowrap', textAlign: 'right' }}>
            {plural(r.events, 'event')}
            <Text span size="xs" c="dimmed">
              {'  '}
              {num(r.entrants)} entrants
            </Text>
          </Text>
        </div>
      ))}
    </div>
  );
}

function CharacterTile({ name, url }: { name: string; url: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="char-tile" title={name}>
      {url && !failed ? (
        <img src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
      ) : (
        <div className="char-blank" aria-hidden>
          {name.slice(0, 1).toUpperCase()}
        </div>
      )}
      <div className="char-name">{name}</div>
    </div>
  );
}

function Characters({ game, detail, onRefresh, refreshing }: { game: GameRow; detail: GameDetail; onRefresh: () => void; refreshing: boolean }) {
  const [downloading, setDownloading] = useState(false);
  const withImages = detail.characters.filter((c) => c.imageUrl);

  const download = async () => {
    const folder = await api.games.pickFolder();
    if (!folder) return;
    setDownloading(true);
    try {
      const items = withImages.map((c) => ({ url: c.imageUrl!, filename: `${c.name}${imageExt(c.imageUrl!)}` }));
      const r = await api.games.downloadImages(items, folder);
      const msg = r.failed
        ? `Saved ${plural(r.success, 'image')}; ${r.failed} couldn’t be downloaded.`
        : `Saved ${plural(r.success, 'character image')} for ${gameShort(game)}.`;
      notifyWithAction(msg, 'Open folder', () => void api.app.openPath(folder));
    } catch (e) {
      notifyError(e);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Panel
      title={
        <>
          Characters{' '}
          <Text span c="dimmed" size="sm" className="num" fw={400}>
            {detail.characters.length || ''}
          </Text>
        </>
      }
      actions={
        detail.characters.length > 0 ? (
          <>
            <Tooltip label={withImages.length ? 'Save every character icon into a folder' : 'start.gg has no images for these characters'}>
              <Button
                size="compact-sm"
                variant="default"
                leftSection={<IconPhotoDown size={14} />}
                // data-disabled keeps the tooltip working on a disabled-looking button.
                data-disabled={!withImages.length || undefined}
                onClick={(e) => {
                  if (!withImages.length) return e.preventDefault();
                  void download();
                }}
                loading={downloading}
              >
                Download images
              </Button>
            </Tooltip>
            <Tooltip label="Update the roster and icons from start.gg">
              <ActionIcon variant="subtle" color="gray" onClick={onRefresh} loading={refreshing} aria-label="Update characters from start.gg">
                <IconRefresh size={16} />
              </ActionIcon>
            </Tooltip>
          </>
        ) : undefined
      }
    >
      {detail.characters.length === 0 ? (
        <Group justify="space-between" gap="sm">
          <Text size="sm" c="dimmed">
            No characters saved yet.
          </Text>
          <Button size="compact-sm" variant="default" leftSection={<IconRefresh size={14} />} onClick={onRefresh} loading={refreshing}>
            Get the roster from start.gg
          </Button>
        </Group>
      ) : (
        <div className="char-grid">
          {detail.characters.map((c) => (
            <CharacterTile key={c.id} name={c.name} url={c.imageUrl} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function SectionLoader({ error }: { error?: string | null }) {
  if (error) {
    return (
      <Text size="sm" c="red.3" px={16} pb={16}>
        Couldn’t load this part: {error}
      </Text>
    );
  }
  return (
    <Group justify="center" py="lg">
      <Loader size="sm" />
    </Group>
  );
}

/* ───────────── the panel ───────────── */

export function GameDetailView({
  row,
  detail,
  error,
  games,
  actions,
}: {
  row: GameRow;
  /** Null while the full detail is loading. */
  detail: GameDetail | null;
  error?: string | null;
  games: GameRow[];
  actions: GameActions;
}) {
  const app = useApp();
  const [refreshing, setRefreshing] = useState(false);
  const [notDupes, setNotDupes] = useState(readNotDupes);
  const canonical = row.aliasOf != null ? games.find((g) => g.gameId === row.aliasOf) ?? null : null;
  const dupes = row.aliasOf == null ? likelyDuplicates(row, games).filter((g) => !notDupes.has(pairKey(row.gameId, g.gameId))) : [];
  const aliasRows = games.filter((g) => g.aliasOf === row.gameId);
  const status = STATUS[row.status];
  const rankingGameId = row.aliasOf ?? row.gameId;

  const refresh = async () => {
    setRefreshing(true);
    try {
      await actions.refresh(row);
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      {/* Header */}
      <section className="panel" style={{ padding: 18 }}>
        <div className="detail-head">
          <div className="detail-title">
            <GameLogo name={row.name} abbr={row.abbr} url={row.logoUrl} size={64} />
            <div style={{ minWidth: 0 }}>
              <Title order={2} className="display" style={{ fontWeight: 650 }} lineClamp={2}>
                {row.name}
              </Title>
              <Group gap={12} mt={6} wrap="wrap">
                <Badge color={status.color} variant="light">
                  {status.label}
                </Badge>
                <AbbrEditor value={row.abbr} onSave={(v) => actions.saveAbbr(row, v)} />
                <Text size="xs" c="dimmed">
                  start.gg ID {row.gameId}
                </Text>
              </Group>
            </div>
          </div>
          <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0, marginLeft: 'auto' }}>
            {row.status === 'pending' && (
              <Button leftSection={<IconCheck size={16} />} onClick={() => actions.track(row)}>
                Track
              </Button>
            )}
            {row.status === 'blocked' ? (
              <Button variant="default" leftSection={<IconRestore size={16} />} onClick={() => actions.unblock(row)}>
                Track again
              </Button>
            ) : (
              <Button variant="light" color="red" leftSection={<IconBan size={16} />} onClick={() => actions.block(row)}>
                Block
              </Button>
            )}
            <Menu position="bottom-end" width={230}>
              <Menu.Target>
                <ActionIcon variant="default" size={36} aria-label="More actions">
                  <IconDots size={18} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Item leftSection={<IconRefresh size={15} />} onClick={refresh}>
                  Update from start.gg
                </Menu.Item>
                {row.aliasOf == null && row.status !== 'blocked' && (
                  <Menu.Item leftSection={<IconArrowMerge size={15} />} onClick={() => actions.merge(row)}>
                    Same game as…
                  </Menu.Item>
                )}
                {canonical && (
                  <Menu.Item leftSection={<IconArrowsSplit2 size={15} />} onClick={() => actions.separate(row, canonical)}>
                    Separate from {gameShort(canonical)}
                  </Menu.Item>
                )}
                {row.status === 'active' && (
                  <Menu.Item leftSection={<IconChartBar size={15} />} onClick={() => actions.openRankings(row)}>
                    Open rankings
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </Group>
        </div>

        {canonical && (
          <div className="hint-bar" style={{ marginTop: 14 }}>
            <IconArrowMerge size={18} color="var(--afgc-azure)" style={{ flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              Counts as <b>{canonical.name}</b>. Its events and players are part of that game’s rankings.
            </div>
            <Button size="compact-sm" variant="subtle" color="azure" onClick={() => actions.select(canonical.gameId)}>
              Open {gameShort(canonical)}
            </Button>
            <Button size="compact-sm" variant="subtle" color="gray" onClick={() => actions.separate(row, canonical)}>
              Separate
            </Button>
          </div>
        )}

        {dupes.length > 0 && (
          <div className="hint-bar" data-tone="gold" style={{ marginTop: 14 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              Possibly the same game as <b>{dupes[0].name}</b>
              {dupes.length > 1 ? ` and ${plural(dupes.length - 1, 'other')}` : ''}
              {row.abbr && dupes[0].abbr.toLowerCase() === row.abbr.toLowerCase() ? ' (same short name)' : ''}. If start.gg lists one game twice, count them as one.
            </div>
            <Button size="compact-sm" variant="subtle" color="gold" onClick={() => actions.merge(row, dupes[0].gameId)}>
              Count as one game
            </Button>
            <Tooltip label="They’re different games">
              <CloseButton
                size="sm"
                aria-label="Not the same game"
                onClick={() => {
                  for (const d of dupes) rememberNotDupe(row.gameId, d.gameId);
                  setNotDupes(readNotDupes());
                  notifyInfo('Got it. That hint won’t show again for these games.');
                }}
              />
            </Tooltip>
          </div>
        )}

        <div className="stat-strip" style={{ marginTop: 18 }}>
          <Stat label="Events" value={num(row.eventCount)} />
          <Stat label="Tournaments" value={num(row.tournamentCount)} />
          <Stat label="Players" value={num(row.playerCount)} />
          <Stat label="Sets" value={num(row.setCount)} />
          <Stat label="Latest event" value={row.lastEventAt ? formatShortDate(row.lastEventAt) : '–'} hint={row.lastEventAt ? relative(row.lastEventAt) : 'None imported'} />
        </div>
      </section>

      <div className="detail-columns">
        {(row.status === 'active' || (detail && detail.eventsByYear.length > 0) || aliasRows.length > 0) && (
          <div className="detail-column">
            {row.status === 'active' && (
              <Panel
                title="Top players"
                actions={
                  <Button size="compact-sm" variant="subtle" color="azure" onClick={() => actions.openRankings(row)}>
                    Full rankings
                  </Button>
                }
                padded={false}
              >
                {!detail ? (
                  <SectionLoader error={error} />
                ) : detail.topPlayers.length === 0 ? (
                  <Text size="sm" c="dimmed" px={16} pb={16}>
                    Nobody is ranked yet. Rankings need players with at least 10 sets in the last year.
                  </Text>
                ) : (
                  <div style={{ padding: '0 8px 10px' }}>
                    {detail.topPlayers.map((p) => (
                      <button
                        key={p.discriminator}
                        className="row-button"
                        onClick={() => app.openPlayer(p.discriminator, rankingGameId)}
                        style={{ padding: '6px 8px' }}
                      >
                        <span style={{ width: 30, textAlign: 'center', flexShrink: 0 }}>
                          <RankNumeral rank={p.worldRank} size={20} />
                        </span>
                        <CountryChip country={p.country} inferred={p.homeCountry} />
                        <span className="truncate" style={{ flex: 1, minWidth: 0 }}>
                          <PlayerName prefix={p.prefix} gamertag={p.gamertag} size={14} />
                        </span>
                        <Text span size="sm" className="display num" fw={650}>
                          {Math.round(p.score)}
                        </Text>
                      </button>
                    ))}
                  </div>
                )}
              </Panel>
            )}

            {detail && detail.eventsByYear.length > 0 && (
              <Panel title="Events by year">
                <YearBars rows={detail.eventsByYear} />
              </Panel>
            )}

            {aliasRows.length > 0 && (
              <Panel title="Other start.gg listings" padded={false}>
                <Text size="xs" c="dimmed" px={16} pb={8}>
                  These count as {gameShort(row)} everywhere in the app.
                </Text>
                <div style={{ padding: '0 8px 10px' }}>
                  {aliasRows.map((a) => (
                    <Group key={a.gameId} gap={10} wrap="nowrap" px={8} py={6}>
                      <GameLogo name={a.name} abbr={a.abbr} url={a.logoUrl} size={28} />
                      <UnstyledButton style={{ flex: 1, minWidth: 0 }} onClick={() => actions.select(a.gameId)}>
                        <Text size="sm" fw={600} component="span" display="block" className="truncate">
                          {a.name}
                        </Text>
                        <Text size="xs" c="dimmed" component="span" display="block">
                          start.gg ID {a.gameId}, {plural(a.eventCount, 'event')}
                        </Text>
                      </UnstyledButton>
                      <Button size="compact-sm" variant="subtle" color="gray" onClick={() => actions.separate(a, row)}>
                        Separate
                      </Button>
                    </Group>
                  ))}
                </div>
              </Panel>
            )}
          </div>
        )}

        <div className="detail-column">
          <Panel title="Recent events" padded={false}>
            {!detail ? (
              <SectionLoader error={error} />
            ) : detail.recentEvents.length === 0 ? (
              <Text size="sm" c="dimmed" px={16} pb={16}>
                {row.status === 'blocked'
                  ? 'No events stored. Imports skip this game while it’s blocked.'
                  : 'No events imported yet. They appear here when you import tournaments that run this game.'}
              </Text>
            ) : (
              <div style={{ padding: '0 8px 10px' }}>
                {detail.recentEvents.map((e) => (
                  <button key={e.eventId} className="row-button" onClick={() => app.openTournament(e.tournamentId)} style={{ padding: '6px 8px' }}>
                    <Text span size="xs" c="dimmed" className="num" style={{ width: 82, flexShrink: 0 }}>
                      {formatShortDate(e.startAt)}
                    </Text>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <Text size="sm" fw={600} component="span" display="block" className="truncate">
                        {e.tournamentName}
                      </Text>
                      <Text size="xs" c="dimmed" component="span" display="block" className="truncate">
                        {e.name}
                      </Text>
                    </span>
                    <Text span size="xs" c="dimmed" className="num" style={{ flexShrink: 0 }}>
                      {e.entrants ? plural(e.entrants, 'entrant') : ''}
                    </Text>
                  </button>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>

      {detail ? <Characters game={row} detail={detail} onRefresh={refresh} refreshing={refreshing} /> : <SectionLoader error={error} />}
    </div>
  );
}
