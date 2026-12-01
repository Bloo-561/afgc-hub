// src/renderer/pages/tournaments/StandingsModal.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Group, Loader, Modal, ScrollArea, Text, TextInput } from '@mantine/core';
import { IconCopy, IconSearch } from '@tabler/icons-react';
import type { EventRow } from '../../../shared/api';
import { api } from '../../lib/api';
import { useQuery } from '../../lib/hooks';
import { ordinal, plural } from '../../lib/format';
import { notifyError, notifyOk, useApp } from '../../lib/app-context';
import { CountryChip, EmptyState, PlayerName } from '../../components/ui';
import { Z_OVER_DRAWER, useEscapeToClose } from './shared';

const MEDAL: Record<number, string> = { 1: 'var(--afgc-gold)', 2: 'var(--afgc-silver)', 3: 'var(--afgc-bronze)' };

/**
 * `requestKey` changes every time the modal is opened, so each opening loads
 * fresh rows and never flashes the previous event's.
 */
export function StandingsModal({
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
    () => (eventId ? api.tournaments.standings(eventId).then((rows) => ({ key: requestKey, rows })) : Promise.resolve(null)),
    [eventId, requestKey],
    opened ? ['tournaments', 'players'] : []
  );
  const [search, setSearch] = useState('');
  useEffect(() => setSearch(''), [requestKey]);
  const loaded = q.data && q.data.key === requestKey ? q.data.rows : null;
  const rows = loaded || [];
  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    if (!s) return rows;
    return rows.filter((r) => r.gamertag.toLowerCase().includes(s) || r.prefix.toLowerCase().includes(s));
  }, [rows, search]);

  const copy = async () => {
    const lines = rows.map((r) => `${ordinal(r.placement)}  ${r.prefix ? `${r.prefix} | ` : ''}${r.gamertag}`);
    try {
      await api.app.copyText([`${event?.name} at ${tournamentName}`, '', ...lines].join('\n'));
      notifyOk(`Copied ${plural(rows.length, 'placing')}`);
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={620}
      zIndex={Z_OVER_DRAWER}
      closeOnEscape={false}
      title={
        <div>
          <Text className="display" fw={650} size="lg">
            Standings
          </Text>
          <Text size="xs" c="dimmed">
            {event?.name} at {tournamentName}
          </Text>
        </div>
      }
    >
      <div ref={marker}>
        <Group justify="space-between" mb="sm" wrap="nowrap">
          <TextInput
            placeholder="Find a player"
            leftSection={<IconSearch size={15} />}
            value={search}
            onChange={(e) => setSearch(e.currentTarget.value)}
            w={240}
            data-autofocus
          />
          <Group gap="xs" wrap="nowrap">
            <Text size="xs" c="dimmed">
              {plural(rows.length, 'player')}
            </Text>
            <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} onClick={copy} disabled={!rows.length}>
              Copy
            </Button>
          </Group>
        </Group>
        <div className="list-box">
          {q.error ? (
            <EmptyState title="Couldn’t load standings">{q.error}</EmptyState>
          ) : !loaded ? (
            <Group p="xl" justify="center">
              <Loader size="sm" />
            </Group>
          ) : !rows.length ? (
            <EmptyState title="No standings yet">Standings appear once the event is over and you refresh it from start.gg.</EmptyState>
          ) : !shown.length ? (
            <EmptyState title="Nobody by that name" />
          ) : (
            <ScrollArea.Autosize mah="60vh" type="auto" offsetScrollbars>
              {shown.map((r, i) => {
                const tie = !search && i > 0 && shown[i - 1].placement === r.placement;
                return (
                  <div key={r.discriminator} className="t-standing">
                    <span className="t-standing-place" style={{ color: MEDAL[r.placement], visibility: tie ? 'hidden' : undefined }}>
                      {ordinal(r.placement)}
                    </span>
                    <CountryChip country={r.country} />
                    <div style={{ minWidth: 0 }} className="truncate">
                      <PlayerName
                        prefix={r.prefix}
                        gamertag={r.gamertag}
                        size={r.placement === 1 ? 16 : 14}
                        onClick={() => app.openPlayer(r.discriminator, event?.gameId ?? undefined)}
                      />
                    </div>
                    <Text size="sm" className="num" c={r.wins + r.losses ? undefined : 'dimmed'} ta="right">
                      {r.wins + r.losses ? `${r.wins}–${r.losses}` : '–'}
                    </Text>
                  </div>
                );
              })}
            </ScrollArea.Autosize>
          )}
        </div>
      </div>
    </Modal>
  );
}
