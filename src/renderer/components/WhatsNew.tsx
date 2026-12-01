// src/renderer/components/WhatsNew.tsx
//
// Shown once after the database is upgraded: what changed in the user's data.
import { useEffect, useState } from 'react';
import { Button, Group, List, Modal, Stack, Text } from '@mantine/core';
import { IconCheck } from '@tabler/icons-react';
import type { MigrationReport } from '../../shared/api';
import { api } from '../lib/api';

export function WhatsNew() {
  const [report, setReport] = useState<MigrationReport | null>(null);
  useEffect(() => {
    api.app.info().then((i) => setReport(i.migrationReport));
  }, []);
  if (!report || !report.lines.length) return null;
  const close = () => {
    void api.app.dismissMigrationReport();
    setReport(null);
  };
  return (
    <Modal opened onClose={close} size="lg" title={<Text fw={650} className="display" size="xl">Your database was upgraded</Text>}>
      <Stack gap="md">
        <Text size="sm" c="dimmed">
          This version cleaned up your data in one pass. Nothing was lost: a full copy of the old database was saved first.
        </Text>
        <List spacing={6} size="sm" icon={<IconCheck size={15} color="var(--afgc-mint)" style={{ marginTop: 3 }} />}>
          {report.lines.map((l, i) => (
            <List.Item key={i}>{l}</List.Item>
          ))}
        </List>
        <Text size="sm" c="dimmed">
          World rankings are being rebuilt with the new model in the background. Progress shows in the Tasks tray at the top right.
        </Text>
        <Group justify="flex-end">
          {report.backupFile && (
            <Button variant="default" onClick={() => api.backups.openFolder()}>
              Show backup
            </Button>
          )}
          <Button onClick={close}>Got it</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
