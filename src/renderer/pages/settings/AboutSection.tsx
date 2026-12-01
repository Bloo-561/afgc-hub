// src/renderer/pages/settings/AboutSection.tsx
import { Button, Code, Group, SimpleGrid, Text } from '@mantine/core';
import { IconFolderOpen } from '@tabler/icons-react';
import type { AppInfo } from '../../../shared/api';
import { api } from '../../lib/api';
import { bytes, num } from '../../lib/format';
import { Panel, Stat } from '../../components/ui';

export function AboutSection({ info }: { info?: AppInfo }) {
  return (
    <Panel
      title="About"
      actions={
        info && (
          <Text size="xs" c="dimmed">
            Version {info.version}, database version {info.schemaVersion}
          </Text>
        )
      }
    >
      {!info ? (
        <Text size="sm" c="dimmed">
          Loading…
        </Text>
      ) : (
        <>
          <SimpleGrid cols={{ base: 3, md: 5 }} spacing="md" mb="md">
            <Stat label="Tournaments" value={num(info.counts.tournaments)} />
            <Stat label="Events" value={num(info.counts.events)} />
            <Stat label="Players" value={num(info.counts.players)} />
            <Stat label="Sets" value={num(info.counts.sets)} />
            <Stat label="Tracked games" value={num(info.counts.games)} />
          </SimpleGrid>
          <div style={{ borderTop: '1px solid var(--afgc-line-soft)', paddingTop: 12 }}>
            <Text size="xs" c="dimmed" mb={4}>
              Database file, {bytes(info.dbSizeBytes)}
            </Text>
            <Group gap="xs" wrap="nowrap" align="center">
              <Code style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{info.dbPath}</Code>
              <Button variant="default" size="sm" leftSection={<IconFolderOpen size={16} />} onClick={() => api.app.openPath(info.userDataPath)} style={{ flexShrink: 0 }}>
                Open data folder
              </Button>
            </Group>
          </div>
        </>
      )}
    </Panel>
  );
}
