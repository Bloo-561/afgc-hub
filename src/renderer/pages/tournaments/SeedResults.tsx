// src/renderer/pages/tournaments/SeedResults.tsx
//
// A seeded entrant list (by world rating) with copy and CSV export. Used by the
// "Seed an event" tab of the import modal and by "Seed by rating" in the
// tournament drawer.
import { useRef } from 'react';
import { Badge, Button, Group, Loader, Modal, ScrollArea, Text, Tooltip } from '@mantine/core';
import { IconCopy, IconFileExport, IconFileSpreadsheet } from '@tabler/icons-react';
import type { SeedResult } from '../../../shared/api';
import { api } from '../../lib/api';
import { useQuery } from '../../lib/hooks';
import { num, plural } from '../../lib/format';
import { findCountry } from '../../lib/countries';
import { notifyError, notifyOk, useApp } from '../../lib/app-context';
import { CountryChip, EmptyState, PlayerName } from '../../components/ui';
import { ErrorNote, Z_OVER_DRAWER, csvCell, fileSafe, useEscapeToClose } from './shared';

function seedText(r: SeedResult): string {
  const date = new Date().toISOString().slice(0, 10);
  const head = `${r.eventName}${r.tournamentName ? ` at ${r.tournamentName}` : ''}, seeded by world rating (${date})`;
  const lines = r.rows.map((s) => `${s.seed}. ${s.prefix ? `${s.prefix} | ` : ''}${s.gamertag}${s.score == null ? ' (unrated)' : ''}`);
  return [head, '', ...lines].join('\n');
}

function seedCsv(r: SeedResult): string {
  const head = ['Seed', 'Prefix', 'Player', 'Country', 'World rank', 'Score', 'Rating', 'Uncertainty', 'Rated sets', 'start.gg id'];
  const lines = r.rows.map((s) =>
    [
      s.seed,
      s.prefix,
      s.gamertag,
      findCountry(s.country)?.name || s.country,
      s.worldRank ?? '',
      s.score == null ? '' : Math.round(s.score),
      s.rating == null ? '' : Math.round(s.rating),
      s.rd == null ? '' : Math.round(s.rd),
      s.sets,
      s.discriminator,
    ]
      .map(csvCell)
      .join(',')
  );
  return '﻿' + [head.join(','), ...lines].join('\n');
}

export function SeedResults({ result, maxHeight = '52vh' }: { result: SeedResult; maxHeight?: string }) {
  const app = useApp();
  const rated = result.rows.filter((r) => r.score != null).length;

  const copy = async () => {
    try {
      await api.app.copyText(seedText(result));
      notifyOk(`Copied ${plural(result.rows.length, 'seed')}`);
    } catch (e) {
      notifyError(e);
    }
  };
  const save = async () => {
    try {
      const file = await api.app.saveTextFile(`${fileSafe(`${result.tournamentName} ${result.eventName}`)}_seeds.csv`, seedCsv(result), [
        { name: 'CSV', extensions: ['csv'] },
      ]);
      if (file) notifyOk(`Saved ${plural(result.rows.length, 'seed')}`);
    } catch (e) {
      notifyError(e);
    }
  };

  const sheet = async () => {
    try {
      const file = await api.app.saveSeedingSheet(result);
      if (file) notifyOk('Seeding chart saved. Upload it to Google Drive and open it with Google Sheets.', 'Seeding chart');
    } catch (e) {
      notifyError(e);
    }
  };

  return (
    <div>
      <Group justify="space-between" align="flex-end" mb="sm" wrap="nowrap" gap="md">
        <div style={{ minWidth: 0 }}>
          <Text className="display truncate" fw={650} size="lg">
            {result.eventName || 'Event'}
          </Text>
          <Text size="xs" c="dimmed" className="truncate">
            {[result.tournamentName, result.gameName].filter(Boolean).join(', ')}
          </Text>
          <Text size="xs" c="dimmed" mt={2}>
            {plural(result.rows.length, 'entrant')}, {rated === result.rows.length ? 'all rated' : `${num(rated)} rated`}
          </Text>
        </div>
        <Group gap="xs" wrap="nowrap" style={{ flexShrink: 0 }}>
          <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} onClick={copy} disabled={!result.rows.length}>
            Copy as text
          </Button>
          <Button size="xs" variant="default" leftSection={<IconFileExport size={14} />} onClick={save} disabled={!result.rows.length}>
            Save CSV
          </Button>
          <Tooltip label="A seeding chart for your seeding team: dropdowns per seeder, a finalized column that flags doubles, notes and recent results. Works in Google Sheets and Excel." multiline w={280}>
            <Button size="xs" variant="light" color="azure" leftSection={<IconFileSpreadsheet size={14} />} onClick={sheet} disabled={!result.rows.length}>
              Seeding chart
            </Button>
          </Tooltip>
        </Group>
      </Group>
      {!result.gameId && (
        <Text size="xs" c="gold.4" mb="xs">
          start.gg didn’t say which game this event is, so these are in registration order.
        </Text>
      )}
      <div className="list-box">
        {!result.rows.length ? (
          <EmptyState title="Nobody has registered yet" />
        ) : (
          <ScrollArea.Autosize mah={maxHeight} type="auto" offsetScrollbars>
            {result.rows.map((s) => {
              const unrated = s.score == null;
              return (
                <div key={s.discriminator} className="seed-row" data-unrated={unrated}>
                  <span className="seed-num">{s.seed}</span>
                  <CountryChip country={s.country} />
                  <div style={{ minWidth: 0 }} className="truncate">
                    <PlayerName prefix={s.prefix} gamertag={s.gamertag} size={14} onClick={result.gameId ? () => app.openPlayer(s.discriminator, result.gameId!) : undefined} />
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    {unrated ? (
                      <Badge size="sm" color="gray" variant="outline">
                        Unrated
                      </Badge>
                    ) : s.worldRank ? (
                      <Tooltip label="World rank">
                        <Text span size="sm" className="display num" fw={600}>
                          #{s.worldRank}
                        </Text>
                      </Tooltip>
                    ) : (
                      <Tooltip label={`Not ranked yet: ${plural(s.sets, 'rated set')}`}>
                        <Text span size="xs" c="dimmed">
                          Not ranked
                        </Text>
                      </Tooltip>
                    )}
                  </div>
                  <Text size="sm" className="display num" ta="right" c={unrated ? 'dimmed' : undefined}>
                    {unrated ? '–' : Math.round(s.score!)}
                  </Text>
                </div>
              );
            })}
          </ScrollArea.Autosize>
        )}
      </div>
    </div>
  );
}

/** "Seed by rating" from the tournament drawer. A new `requestKey` refetches. */
export function SeedModal({ url, opened, requestKey, onClose }: { url: string | null; opened: boolean; requestKey: number; onClose: () => void }) {
  const app = useApp();
  const marker = useRef<HTMLDivElement>(null);
  useEscapeToClose(marker, opened, onClose);
  const q = useQuery(() => (url ? api.importer.seedEvent(url).then((result) => ({ key: requestKey, result })) : Promise.resolve(null)), [url, requestKey]);
  const result = q.data && q.data.key === requestKey ? q.data.result : null;
  return (
    <Modal
      opened={opened}
      onClose={onClose}
      size={640}
      zIndex={Z_OVER_DRAWER}
      closeOnEscape={false}
      title={
        <Text className="display" fw={650} size="lg">
          Seed by rating
        </Text>
      }
    >
      <div ref={marker}>
        {q.error && !q.loading ? (
          <ErrorNote
            message={q.error}
            onOpenSettings={() => {
              onClose();
              app.go('settings');
            }}
          />
        ) : !result ? (
          <Group py="xl" justify="center" gap="sm">
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              Fetching entrants from start.gg
            </Text>
          </Group>
        ) : (
          <SeedResults result={result} />
        )}
      </div>
    </Modal>
  );
}
