// src/renderer/pages/people/LinkSeriesModal.tsx
//
// Suggests linking start.gg listings that are the same game or one series
// (Skullgirls + Skullgirls 2nd Encore, the three Asuka 120% releases…), so
// their events and rankings count together. Games with different short names
// are never suggested, which keeps UNICLR and UNI2 apart.
import { useEffect, useState } from 'react';
import { Button, Checkbox, Group, Modal, Stack, Text } from '@mantine/core';
import type { GameLinkGroup } from '../../../shared/api';
import { api } from '../../lib/api';
import { notifyError, notifyOk } from '../../lib/app-context';
import { plural } from '../../lib/format';

export function LinkSeriesModal({ opened, groups, onClose }: { opened: boolean; groups: GameLinkGroup[]; onClose: () => void }) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (opened) setPicked(new Set(groups.map((g) => g.canonical.gameId)));
  }, [opened, groups]);

  const toggle = (id: number) =>
    setPicked((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const link = async () => {
    setBusy(true);
    try {
      const chosen = groups.filter((g) => picked.has(g.canonical.gameId));
      const r = await api.games.linkGroups(chosen.map((g) => ({ canonicalId: g.canonical.gameId, aliasIds: g.others.map((o) => o.gameId) })));
      notifyOk(r.message);
      onClose();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={opened} onClose={onClose} size="lg" title={<Text fw={650} className="display" size="lg">Link games from the same series</Text>}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          These start.gg listings share a short name or title. Linked listings count as the main game everywhere: events, players and one shared world
          ranking. Games with different short names (like UNICLR and UNI2) are never suggested. You can split them again from a game's menu.
        </Text>
        {groups.map((g) => (
          <div key={g.canonical.gameId} className="panel" style={{ padding: '12px 14px' }}>
            <Checkbox
              checked={picked.has(g.canonical.gameId)}
              onChange={() => toggle(g.canonical.gameId)}
              label={
                <div>
                  <Text fw={650} className="display">
                    {g.label}
                  </Text>
                  <Text size="sm">
                    Main game: {g.canonical.name}{' '}
                    <Text span size="xs" c="dimmed">
                      ({plural(g.canonical.events, 'event')})
                    </Text>
                  </Text>
                  {g.others.map((o) => (
                    <Text size="sm" c="dimmed" key={o.gameId}>
                      Counts as it: {o.name} ({plural(o.events, 'event')})
                    </Text>
                  ))}
                </div>
              }
            />
          </div>
        ))}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={link} loading={busy} disabled={!picked.size}>
            Link {plural(picked.size, 'group')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
