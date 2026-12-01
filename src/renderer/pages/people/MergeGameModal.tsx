// src/renderer/pages/people/MergeGameModal.tsx
//
// "Same game as…": start.gg sometimes lists one game under two IDs. Merging
// makes both count as one game everywhere (rankings, circuits, player cards).
import { useEffect, useMemo, useState } from 'react';
import { Button, Group, Modal, SegmentedControl, Select, Stack, Text, type ComboboxItem, type OptionsFilter } from '@mantine/core';
import type { GameRow } from '../../../shared/api';
import { plural } from '../../lib/format';
import { normalizeTitle } from './helpers';

export interface MergeChoice {
  aliasId: number;
  canonicalId: number;
}

/** Other games that look like the same game: same short name or same title once punctuation is ignored. */
export function likelyDuplicates(game: GameRow, all: GameRow[]): GameRow[] {
  if (game.status === 'blocked' || game.status === 'placeholder') return [];
  const abbr = game.abbr.trim().toLowerCase();
  const title = normalizeTitle(game.name);
  const family = new Set([game.gameId, game.aliasOf ?? -1]);
  return all.filter(
    (g) =>
      !family.has(g.gameId) &&
      g.aliasOf == null &&
      (g.status === 'active' || g.status === 'pending') &&
      ((abbr && g.abbr.trim().toLowerCase() === abbr) || (title && normalizeTitle(g.name) === title))
  );
}

export function MergeGameModal({
  game,
  games,
  initialTarget,
  opened,
  onClose,
  onConfirm,
}: {
  game: GameRow | null;
  games: GameRow[];
  initialTarget?: number | null;
  opened: boolean;
  onClose: () => void;
  onConfirm: (choice: MergeChoice) => Promise<void>;
}) {
  const [target, setTarget] = useState<string | null>(null);
  const [main, setMain] = useState<string>('');
  const [busy, setBusy] = useState(false);

  const candidates = useMemo(() => {
    if (!game) return [];
    const dupes = new Set(likelyDuplicates(game, games).map((g) => g.gameId));
    return games
      .filter((g) => g.gameId !== game.gameId && g.aliasOf == null && (g.status === 'active' || g.status === 'pending'))
      .sort((a, b) => Number(dupes.has(b.gameId)) - Number(dupes.has(a.gameId)) || a.name.localeCompare(b.name));
  }, [game, games]);
  const byId = useMemo(() => new Map(games.map((g) => [g.gameId, g])), [games]);

  useEffect(() => {
    if (!opened || !game) return;
    const t = initialTarget && candidates.some((c) => c.gameId === initialTarget) ? String(initialTarget) : null;
    setTarget(t);
    setBusy(false);
  }, [opened, game, initialTarget, candidates]);

  const other = target ? byId.get(Number(target)) ?? null : null;
  // Default: the listing with more events stays the main one.
  useEffect(() => {
    if (!game || !other) return;
    setMain(String(other.eventCount > game.eventCount ? other.gameId : game.gameId));
  }, [game, other]);

  if (!game) return null;

  const options = candidates.map((g) => ({ value: String(g.gameId), label: g.name }));
  const filter: OptionsFilter = ({ options: opts, search }) => {
    const q = search.trim().toLowerCase();
    if (!q) return opts;
    return (opts as ComboboxItem[]).filter((o) => {
      const g = byId.get(Number(o.value));
      return o.label.toLowerCase().includes(q) || (g?.abbr || '').toLowerCase().includes(q) || o.value === q;
    });
  };
  const describe = (g: GameRow) => `${g.abbr ? `${g.abbr}, ` : ''}${plural(g.eventCount, 'event')}, start.gg ID ${g.gameId}`;

  // Labels that tell the two listings apart even when start.gg named them the same.
  const labelFor = (g: GameRow) => {
    if (!other) return g.name;
    if (game.name === other.name) return `ID ${g.gameId}, ${plural(g.eventCount, 'event')}`;
    if (!game.abbr || !other.abbr || game.abbr.toLowerCase() === other.abbr.toLowerCase()) return g.name;
    return g.abbr;
  };
  const mainGame = other && main === String(other.gameId) ? other : game;
  const aliasGame = mainGame === game ? other : game;

  const submit = async () => {
    if (!other || !aliasGame) return;
    setBusy(true);
    try {
      await onConfirm({ aliasId: aliasGame.gameId, canonicalId: mainGame.gameId });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} title={<Text fw={650} className="display" size="lg">Same game as…</Text>} size="lg">
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          Use this when start.gg lists one game under two IDs. Results from both then count as one game in rankings, circuits and player cards. You can separate
          them again at any time.
        </Text>
        <Select
          label={`${game.name} is the same game as`}
          placeholder="Pick a game"
          data={options}
          value={target}
          onChange={setTarget}
          filter={filter}
          searchable
          nothingFoundMessage="No tracked game by that name"
          renderOption={({ option }) => {
            const g = byId.get(Number(option.value));
            return (
              <div style={{ minWidth: 0 }}>
                <Text size="sm">{option.label}</Text>
                {g && (
                  <Text size="xs" c="dimmed">
                    {describe(g)}
                  </Text>
                )}
              </div>
            );
          }}
          comboboxProps={{ withinPortal: true }}
        />
        {other && (
          <Stack gap={6}>
            <Text size="sm" fw={600}>
              Which listing is the main one?
            </Text>
            <SegmentedControl
              fullWidth
              value={main}
              onChange={setMain}
              data={[
                { value: String(game.gameId), label: labelFor(game) },
                { value: String(other.gameId), label: labelFor(other) },
              ]}
            />
            <Text size="xs" c="dimmed">
              {mainGame.name} ({plural(mainGame.eventCount, 'event')}) keeps its name and logo. {aliasGame?.name} ({plural(aliasGame?.eventCount ?? 0, 'event')})
              counts toward it.
            </Text>
          </Stack>
        )}
        <Group justify="flex-end" gap="xs">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!other} loading={busy}>
            Count as one game
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
