// src/renderer/pages/settings/MaintenanceSection.tsx
//
// Rarely needed repair tools. Collapsed by default so they stay out of the way.
import { useState } from 'react';
import { Button, Code, Collapse, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { api } from '../../lib/api';
import { notifyError, notifyInfo, notifyOk, useApp } from '../../lib/app-context';
import { num } from '../../lib/format';
import { Panel } from '../../components/ui';
import { SettingRow } from './parts';

export function MaintenanceSection({ tournamentCount }: { tournamentCount?: number }) {
  const app = useApp();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [remapResult, setRemapResult] = useState<string | null>(null);

  const reimport = async () => {
    const { confirmed } = await app.confirm({
      title: 'Re-import every tournament?',
      message: (
        <>
          This downloads {tournamentCount ? <b>{num(tournamentCount)} tournaments</b> : 'every tournament'} from start.gg again with the current
          import rules. It can take a long time. It runs in the background, so you can keep working while it does.
        </>
      ),
      confirmLabel: 'Re-import all',
    });
    if (!confirmed) return;
    setBusy('reimport');
    try {
      await api.maintenance.reimportAll();
      notifyInfo('Follow it under Tasks.', 'Re-import started');
    } catch (err) {
      notifyError(err, 'Couldn’t start the re-import');
    } finally {
      setBusy(null);
    }
  };

  const compact = async () => {
    setBusy('compact');
    try {
      const res = await api.maintenance.compact();
      notifyOk(res.message.replace(' → ', ' to '), 'Database compacted');
    } catch (err) {
      notifyError(err, 'Compacting failed');
    } finally {
      setBusy(null);
    }
  };

  const remap = async () => {
    setBusy('remap');
    setRemapResult(null);
    try {
      const res = await api.maintenance.remapPlaceholderEvents();
      setRemapResult(res.message);
    } catch (err) {
      notifyError(err, 'Couldn’t re-match events');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Panel
      title={
        <UnstyledButton onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'inherit', font: 'inherit' }}>
          {open ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
          Maintenance
        </UnstyledButton>
      }
      actions={
        !open && (
          <Text size="xs" c="dimmed">
            Repair tools you should rarely need
          </Text>
        )
      }
    >
      <Collapse in={open}>
        <SettingRow
          first
          label="Re-import every tournament"
          description="Downloads all start.gg tournaments again. Use it after big changes to how imports work, or if results look incomplete."
        >
          <Button variant="default" onClick={reimport} loading={busy === 'reimport'}>
            Re-import all
          </Button>
        </SettingRow>
        <SettingRow label="Compact the database" description="Gives back disk space left over after deleting data. Takes a few seconds.">
          <Button variant="default" onClick={compact} loading={busy === 'compact'}>
            Compact
          </Button>
        </SettingRow>
        <SettingRow
          label="Re-match placeholder events"
          description="start.gg sometimes files events under a placeholder game. This looks at their names and moves them to the right game where it can tell."
        >
          <Button variant="default" onClick={remap} loading={busy === 'remap'}>
            Re-match
          </Button>
        </SettingRow>
        {remapResult && (
          <Code block mt={4} style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto' }}>
            {remapResult}
          </Code>
        )}
      </Collapse>
    </Panel>
  );
}
