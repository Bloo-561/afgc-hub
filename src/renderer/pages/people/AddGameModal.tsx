// src/renderer/pages/people/AddGameModal.tsx
//
// Find a game on start.gg and start tracking it.
import { useEffect, useState } from 'react';
import { Badge, Button, Group, Loader, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconSearch } from '@tabler/icons-react';
import type { GameStatus, StartggGameHit } from '../../../shared/api';
import { api } from '../../lib/api';
import { useDebounced } from '../../lib/hooks';
import { notifyError, notifyOk, useApp } from '../../lib/app-context';

const STATUS_BADGE: Record<GameStatus, { label: string; color: string }> = {
  active: { label: 'Tracked', color: 'mint' },
  pending: { label: 'Needs review', color: 'gold' },
  blocked: { label: 'Blocked', color: 'red' },
  placeholder: { label: 'Placeholder', color: 'gray' },
};

export function AddGameModal({ opened, onClose, onTracked }: { opened: boolean; onClose: () => void; onTracked: (gameId: number) => void }) {
  const app = useApp();
  const [q, setQ] = useState('');
  const dq = useDebounced(q.trim(), 450);
  const [hits, setHits] = useState<StartggGameHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    if (opened) return;
    setQ('');
    setHits(null);
    setError(null);
  }, [opened]);

  useEffect(() => {
    if (!opened || dq.length < 2) {
      setHits(null);
      setError(null);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    api.games
      .searchStartgg(dq)
      .then((h) => {
        if (!alive) return;
        setHits(h);
        setError(null);
      })
      .catch((e) => {
        if (!alive) return;
        setHits(null);
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [dq, opened]);

  const track = async (h: StartggGameHit) => {
    setBusy(h.id);
    try {
      if (h.status) {
        // Already known (needs review or blocked): flip it to tracked and rate it.
        await api.games.setStatus([h.id], 'active');
      } else {
        const r = await api.games.add(h.id, h.name);
        if (!r.ok) throw new Error(r.message);
      }
      setHits((list) => list?.map((x) => (x.id === h.id ? { ...x, status: 'active' } : x)) ?? null);
      notifyOk(`Now tracking ${h.name}.`);
      onTracked(h.id);
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(null);
    }
  };

  const needsToken = !!error && /token/i.test(error);

  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={650} className="display" size="lg">Add a game</Text>} size="lg">
      <Stack gap="sm">
        <Text size="sm" c="dimmed">
          Search start.gg for the game. Once it’s tracked, its events show up when you import tournaments and in discovery.
        </Text>
        <TextInput
          placeholder="Game name, for example Melty Blood"
          leftSection={<IconSearch size={15} />}
          rightSection={loading ? <Loader size={14} /> : null}
          value={q}
          onChange={(e) => setQ(e.currentTarget.value)}
          data-autofocus
          aria-label="Search start.gg games"
        />
        <div style={{ minHeight: 120, maxHeight: 420, overflowY: 'auto' }}>
          {error ? (
            <Stack align="flex-start" gap={8} py="sm">
              <Text size="sm" c="red.3">
                {error}
              </Text>
              {needsToken && (
                <Button
                  size="xs"
                  variant="default"
                  onClick={() => {
                    onClose();
                    app.go('settings');
                  }}
                >
                  Open Settings
                </Button>
              )}
            </Stack>
          ) : hits == null ? (
            <Text size="sm" c="dimmed" py="sm">
              {dq.length < 2 ? 'Type at least two letters.' : 'Searching…'}
            </Text>
          ) : hits.length === 0 ? (
            <Text size="sm" c="dimmed" py="sm">
              start.gg has no game by that name. Try a shorter search.
            </Text>
          ) : (
            <Stack gap={2}>
              {hits.map((h) => {
                const badge = h.status ? STATUS_BADGE[h.status] : null;
                return (
                  <Group key={h.id} justify="space-between" wrap="nowrap" px={8} py={7} className="row-button" style={{ cursor: 'default' }}>
                    <div style={{ minWidth: 0 }}>
                      <Text fw={600} size="sm" className="truncate">
                        {h.name}
                      </Text>
                      <Text size="xs" c="dimmed">
                        start.gg ID {h.id}
                      </Text>
                    </div>
                    <Group gap={8} wrap="nowrap" style={{ flexShrink: 0 }}>
                      {badge && (
                        <Badge color={badge.color} variant="light" size="sm">
                          {badge.label}
                        </Badge>
                      )}
                      {h.status === 'active' ? null : h.status === 'placeholder' ? null : (
                        <Button size="xs" loading={busy === h.id} disabled={busy != null && busy !== h.id} onClick={() => track(h)}>
                          {h.status === 'blocked' ? 'Track again' : 'Track'}
                        </Button>
                      )}
                    </Group>
                  </Group>
                );
              })}
            </Stack>
          )}
        </div>
      </Stack>
    </Modal>
  );
}
