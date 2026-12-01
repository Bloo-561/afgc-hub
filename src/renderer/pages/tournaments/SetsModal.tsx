// src/renderer/pages/tournaments/SetsModal.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Group, Loader, Modal, ScrollArea, SegmentedControl, Select, Text, TextInput } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import type { EventRow, SetRow } from '../../../shared/api';
import { api } from '../../lib/api';
import { useQuery } from '../../lib/hooks';
import { plural } from '../../lib/format';
import { useApp } from '../../lib/app-context';
import { EmptyState, PlayerName } from '../../components/ui';
import { Z_OVER_DRAWER, useEscapeToClose } from './shared';

interface RoundGroup {
  key: string;
  title: string;
  sets: SetRow[];
}

const phaseOf = (s: SetRow) => s.phase || 'Bracket';

/** Groups sets by pool (when a phase has several) and round, keeping start.gg's order. */
function groupRounds(sets: SetRow[], withPhase: boolean): RoundGroup[] {
  const poolsPerPhase = new Map<string, Set<string>>();
  for (const s of sets) {
    const p = poolsPerPhase.get(phaseOf(s)) || new Set<string>();
    p.add(s.phaseGroup);
    poolsPerPhase.set(phaseOf(s), p);
  }
  const out: RoundGroup[] = [];
  const byKey = new Map<string, RoundGroup>();
  for (const s of sets) {
    const pool = (poolsPerPhase.get(phaseOf(s))?.size || 0) > 1 && s.phaseGroup ? `Pool ${s.phaseGroup}` : '';
    const round = s.round || 'Unnamed round';
    const key = `${phaseOf(s)}|${pool}|${round}`;
    let g = byKey.get(key);
    if (!g) {
      g = { key, title: [withPhase ? phaseOf(s) : '', pool, round].filter(Boolean).join(', '), sets: [] };
      byKey.set(key, g);
      out.push(g);
    }
    g.sets.push(s);
  }
  return out;
}

export function SetsModal({
  event,
  tournamentName,
  opened,
  requestKey,
  onClose,
}: {
  event: EventRow | null;
  tournamentName: string;
  opened: boolean;
  requestKey: number;
  onClose: () => void;
}) {
  const app = useApp();
  const marker = useRef<HTMLDivElement>(null);
  useEscapeToClose(marker, opened, onClose);
  const eventId = event?.eventId ?? null;
  const q = useQuery(
    () => (eventId ? api.tournaments.sets(eventId).then((sets) => ({ key: requestKey, sets })) : Promise.resolve(null)),
    [eventId, requestKey],
    opened ? ['tournaments', 'players'] : []
  );
  const loaded = q.data && q.data.key === requestKey ? q.data.sets : null;
  const sets = useMemo(() => loaded || [], [loaded]);
  const [phase, setPhase] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const phases = useMemo(() => [...new Set(sets.map(phaseOf))], [sets]);
  useEffect(() => {
    setSearch('');
    setPhase(null);
  }, [requestKey]);
  useEffect(() => {
    // Start on the last phase (usually top 8 or finals), the part people look at first.
    if (phases.length && (!phase || !phases.includes(phase))) setPhase(phases[phases.length - 1]);
  }, [phases, phase]);

  const term = search.trim().toLowerCase();
  const visible = useMemo(
    () =>
      sets.filter((s) =>
        term ? s.p1.gamertag?.toLowerCase().includes(term) || s.p2.gamertag?.toLowerCase().includes(term) : phaseOf(s) === phase
      ),
    [sets, phase, term]
  );
  const groups = useMemo(() => groupRounds(visible, !!term && phases.length > 1), [visible, term, phases.length]);
  const dqs = sets.filter((s) => s.isDq).length;

  const side = (s: SetRow, p: 'p1' | 'p2') => {
    const player = s[p];
    const won = !!s.winner && s.winner === player.discriminator;
    return (
      <div className={`t-set-side${p === 'p1' ? ' right' : ''}`} data-won={s.winner ? won : undefined}>
        {player.discriminator ? (
          <PlayerName gamertag={player.gamertag || player.discriminator} size={14} onClick={() => app.openPlayer(player.discriminator, event?.gameId ?? undefined)} />
        ) : (
          <Text size="sm" c="dimmed">
            Bye
          </Text>
        )}
      </div>
    );
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={720}
      zIndex={Z_OVER_DRAWER}
      closeOnEscape={false}
      title={
        <div>
          <Text className="display" fw={650} size="lg">
            Sets
          </Text>
          <Text size="xs" c="dimmed">
            {event?.name} at {tournamentName}
          </Text>
        </div>
      }
    >
      <div ref={marker}>
        <Group justify="space-between" mb="sm" wrap="wrap" gap="sm">
          {phases.length > 1 && phases.length <= 5 ? (
            <SegmentedControl size="xs" data={phases} value={phase || phases[0]} onChange={setPhase} disabled={!!term} />
          ) : phases.length > 5 ? (
            <Select size="xs" data={phases} value={phase} onChange={(v) => v && setPhase(v)} allowDeselect={false} w={220} disabled={!!term} />
          ) : (
            <span />
          )}
          <Group gap="xs" wrap="nowrap">
            <Text size="xs" c="dimmed">
              {plural(sets.length - dqs, 'set')}
              {dqs ? `, ${plural(dqs, 'DQ')}` : ''}
            </Text>
            <TextInput
              size="xs"
              placeholder="Find a player"
              leftSection={<IconSearch size={14} />}
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              w={190}
              data-autofocus
            />
          </Group>
        </Group>
        <div className="list-box">
          {q.error ? (
            <EmptyState title="Couldn’t load sets">{q.error}</EmptyState>
          ) : !loaded ? (
            <Group p="xl" justify="center">
              <Loader size="sm" />
            </Group>
          ) : !sets.length ? (
            <EmptyState title="No sets yet">Sets appear once the event has been played and you refresh it from start.gg.</EmptyState>
          ) : !groups.length ? (
            <EmptyState title="No sets for that player" />
          ) : (
            <ScrollArea.Autosize mah="62vh" type="auto" offsetScrollbars>
              {groups.map((g) => (
                <div key={g.key}>
                  <div className="t-round-head">{g.title}</div>
                  {g.sets.map((s) => (
                    <div key={s.setId} className="t-set" data-dq={s.isDq}>
                      {side(s, 'p1')}
                      <div className="t-set-score">
                        {s.isDq ? (
                          <Badge size="xs" color="gray" variant="outline">
                            DQ
                          </Badge>
                        ) : (
                          <>
                            <span data-won={s.winner === s.p1.discriminator}>{s.p1.score ?? ''}</span>
                            <span className="faint">–</span>
                            <span data-won={s.winner === s.p2.discriminator}>{s.p2.score ?? ''}</span>
                          </>
                        )}
                      </div>
                      {side(s, 'p2')}
                    </div>
                  ))}
                </div>
              ))}
            </ScrollArea.Autosize>
          )}
        </div>
      </div>
    </Modal>
  );
}
