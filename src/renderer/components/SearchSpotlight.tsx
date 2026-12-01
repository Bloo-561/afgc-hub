// src/renderer/components/SearchSpotlight.tsx
import { useEffect, useState } from 'react';
import { Group, Kbd, Modal, ScrollArea, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { IconCalendarEvent, IconDeviceGamepad2, IconSearch, IconUser } from '@tabler/icons-react';
import type { SearchHit } from '../../shared/api';
import { api } from '../lib/api';
import { useDebounced } from '../lib/hooks';
import { useApp } from '../lib/app-context';

const ICONS = { player: IconUser, tournament: IconCalendarEvent, game: IconDeviceGamepad2 };

export function SearchSpotlight({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const dq = useDebounced(q, 180);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    if (!opened) {
      setQ('');
      setHits([]);
    }
  }, [opened]);

  useEffect(() => {
    let alive = true;
    if (dq.trim().length < 2) {
      setHits([]);
      return;
    }
    api.dashboard.search(dq).then((h) => {
      if (alive) {
        setHits(h);
        setCursor(0);
      }
    });
    return () => {
      alive = false;
    };
  }, [dq]);

  const pick = (h: SearchHit) => {
    onClose();
    if (h.kind === 'player') app.openPlayer(h.id);
    else if (h.kind === 'tournament') app.openTournament(Number(h.id));
    else app.go('games', { gameId: Number(h.id) });
  };

  return (
    <Modal opened={opened} onClose={onClose} withCloseButton={false} size={560} yOffset="12vh" centered={false} padding={0}>
      <TextInput
        data-autofocus
        size="lg"
        variant="unstyled"
        px="md"
        placeholder="Find a player, tournament or game"
        leftSection={<IconSearch size={18} />}
        value={q}
        onChange={(e) => setQ(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setCursor((c) => Math.min(hits.length - 1, c + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setCursor((c) => Math.max(0, c - 1));
          } else if (e.key === 'Enter' && hits[cursor]) pick(hits[cursor]);
        }}
        style={{ borderBottom: '1px solid var(--afgc-line)' }}
      />
      <ScrollArea.Autosize mah={420}>
        <Stack gap={0} p={6}>
          {hits.map((h, i) => {
            const Icon = ICONS[h.kind];
            return (
              <UnstyledButton
                key={`${h.kind}-${h.id}`}
                onClick={() => pick(h)}
                onMouseEnter={() => setCursor(i)}
                p="xs"
                style={{ borderRadius: 6, background: i === cursor ? 'rgba(255,79,121,0.12)' : undefined }}
              >
                <Group gap="sm" wrap="nowrap">
                  <Icon size={18} color="var(--afgc-dim)" />
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm" fw={600} className="truncate">
                      {h.title}
                    </Text>
                    <Text size="xs" c="dimmed" className="truncate">
                      {h.subtitle}
                    </Text>
                  </div>
                </Group>
              </UnstyledButton>
            );
          })}
          {dq.trim().length >= 2 && hits.length === 0 && (
            <Text size="sm" c="dimmed" p="md">
              Nothing matches “{dq}”.
            </Text>
          )}
          {dq.trim().length < 2 && (
            <Group gap={6} p="md">
              <Text size="xs" c="dimmed">
                Open this anywhere with
              </Text>
              <Kbd size="xs">Ctrl</Kbd>
              <Kbd size="xs">K</Kbd>
            </Group>
          )}
        </Stack>
      </ScrollArea.Autosize>
    </Modal>
  );
}
