// src/renderer/pages/settings/BackupSection.tsx
//
// Automatic backups, manual backups, restore, export and import of the database.
import { useState } from 'react';
import { Button, Group, Switch, Table, Text, Tooltip } from '@mantine/core';
import { IconDatabaseExport, IconDatabaseImport, IconFolderOpen, IconHistory } from '@tabler/icons-react';
import type { AppSettings, BackupInfo } from '../../../shared/api';
import { api } from '../../lib/api';
import { notifyError, notifyOk, useApp } from '../../lib/app-context';
import { useQuery } from '../../lib/hooks';
import { bytes, relative } from '../../lib/format';
import { EmptyState, Panel } from '../../components/ui';
import { SavedNote, SettingRow, useSavedFlash } from './parts';

const REASONS: Record<string, string> = {
  manual: 'Made by you',
  daily: 'Daily copy',
  imported: 'Copied in',
  'before-restore': 'Before a restore',
  'before-merge': 'Before a player merge',
  'before-block': 'Before removing a blocked game',
  'before-reimport': 'Before a full re-import',
};

function reasonLabel(reason: string) {
  if (REASONS[reason]) return REASONS[reason];
  const upgrade = /^before-v(\d+)/.exec(reason);
  if (upgrade) return `Before the database upgrade to version ${upgrade[1]}`;
  const text = reason.replace(/-/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function when(ts: number) {
  return new Date(ts * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

const SHOWN = 8;

export function BackupSection({ settings, save }: { settings: AppSettings; save: (patch: Partial<AppSettings>) => Promise<boolean> }) {
  const app = useApp();
  const [saved, flash] = useSavedFlash();
  const list = useQuery(() => api.backups.list(), [], ['all']);
  const [busy, setBusy] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const backupNow = async () => {
    setBusy('create');
    try {
      const b = await api.backups.create();
      notifyOk(`${b.name} (${bytes(b.size)})`, 'Backup saved');
      list.reload();
    } catch (err) {
      notifyError(err, 'Backup failed');
    } finally {
      setBusy(null);
    }
  };

  const exportCopy = async () => {
    setBusy('export');
    try {
      const path = await api.backups.exportTo();
      if (path) notifyOk(path, 'Copy saved');
    } catch (err) {
      notifyError(err, 'Couldn’t save the copy');
    } finally {
      setBusy(null);
    }
  };

  const importFile = async () => {
    const { confirmed } = await app.confirm({
      title: 'Replace your database with a file?',
      message: (
        <>
          You’ll pick an AFGC database file next. It replaces everything in the app: tournaments, players, circuits and settings. A backup of your
          current database is taken first, so you can come back to it from this list.
        </>
      ),
      confirmLabel: 'Choose a file',
      danger: true,
    });
    if (!confirmed) return;
    setBusy('import');
    try {
      const res = await api.backups.importFrom();
      if (res.ok) {
        notifyOk(res.message, 'Database replaced');
        setTimeout(() => window.location.reload(), 700);
      } else if (res.message !== 'Cancelled') {
        notifyError(res.message, 'Couldn’t use that file');
      }
    } catch (err) {
      notifyError(err, 'Couldn’t use that file');
    } finally {
      setBusy(null);
    }
  };

  const restore = async (b: BackupInfo) => {
    const { confirmed } = await app.confirm({
      title: 'Restore this backup?',
      message: (
        <>
          Your database goes back to how it was on <b>{when(b.createdAt)}</b>. Anything imported or changed since then is replaced. A backup of
          the current database is taken first.
        </>
      ),
      confirmLabel: 'Restore',
      danger: true,
    });
    if (!confirmed) return;
    setBusy(b.file);
    try {
      const res = await api.backups.restore(b.file);
      notifyOk(res.message, 'Backup restored');
      setTimeout(() => window.location.reload(), 700);
    } catch (err) {
      notifyError(err, 'Restore failed');
      setBusy(null);
    }
  };

  const backups = list.data || [];
  const visible = showAll ? backups : backups.slice(0, SHOWN);

  return (
    <Panel title="Backups" actions={<SavedNote shown={saved} />}>
      <SettingRow
        first
        label="Back up before big changes"
        description="Takes a copy of the database once a day, and before player merges, removing a game’s data, full re-imports and restores. The 12 newest automatic copies are kept."
      >
        <Switch
          checked={settings.autoBackup}
          onChange={async (e) => {
            if (await save({ autoBackup: e.currentTarget.checked })) flash();
          }}
          aria-label="Back up before big changes"
        />
      </SettingRow>

      <Group gap="xs" py="sm" style={{ borderTop: '1px solid var(--afgc-line-soft)' }}>
        <Button leftSection={<IconHistory size={16} />} onClick={backupNow} loading={busy === 'create'}>
          Back up now
        </Button>
        <Tooltip label="Save a copy of the database anywhere, for example a cloud folder">
          <Button variant="default" leftSection={<IconDatabaseExport size={16} />} onClick={exportCopy} loading={busy === 'export'}>
            Export a copy…
          </Button>
        </Tooltip>
        <Button variant="default" leftSection={<IconDatabaseImport size={16} />} onClick={importFile} loading={busy === 'import'}>
          Import a database file…
        </Button>
        <Button variant="subtle" color="gray" leftSection={<IconFolderOpen size={16} />} onClick={() => api.backups.openFolder()}>
          Open backup folder
        </Button>
      </Group>

      {list.error ? (
        <Text size="sm" c="red.4">
          {list.error}
        </Text>
      ) : backups.length === 0 && !list.loading ? (
        <EmptyState title="No backups yet">Use Back up now to make the first one.</EmptyState>
      ) : (
        <>
          <Table verticalSpacing={7} highlightOnHover={false} style={{ marginTop: 4 }}>
            <Table.Thead>
              <Table.Tr>
                <Table.Th style={{ color: 'var(--afgc-faint)', fontWeight: 500, fontSize: 12 }}>Taken</Table.Th>
                <Table.Th style={{ color: 'var(--afgc-faint)', fontWeight: 500, fontSize: 12 }}>Why</Table.Th>
                <Table.Th style={{ color: 'var(--afgc-faint)', fontWeight: 500, fontSize: 12, textAlign: 'right' }}>Size</Table.Th>
                <Table.Th style={{ width: 110 }} />
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {visible.map((b, i) => (
                <Table.Tr key={b.file}>
                  <Table.Td>
                    <Text size="sm" fw={i === 0 ? 600 : 400}>
                      {when(b.createdAt)}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {relative(b.createdAt)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" c="dimmed" title={b.name}>
                      {reasonLabel(b.reason)}
                    </Text>
                  </Table.Td>
                  <Table.Td style={{ textAlign: 'right' }}>
                    <Text size="sm" c="dimmed" className="num">
                      {bytes(b.size)}
                    </Text>
                  </Table.Td>
                  <Table.Td style={{ textAlign: 'right' }}>
                    <Button size="compact-sm" variant="default" onClick={() => restore(b)} loading={busy === b.file} disabled={!!busy && busy !== b.file}>
                      Restore
                    </Button>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          {backups.length > SHOWN && (
            <Button variant="subtle" size="compact-sm" mt={6} onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Show fewer' : `Show all ${backups.length} backups`}
            </Button>
          )}
        </>
      )}
    </Panel>
  );
}
