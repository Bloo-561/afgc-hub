// src/renderer/pages/settings/PreferenceSections.tsx
//
// Import behaviour and ranking defaults.
import { Badge, Button, Group, Select, Switch, Text } from '@mantine/core';
import { IconRefresh } from '@tabler/icons-react';
import type { AppSettings } from '../../../shared/api';
import { api } from '../../lib/api';
import { notifyError, notifyInfo } from '../../lib/app-context';
import { useQuery } from '../../lib/hooks';
import { relative } from '../../lib/format';
import { Panel } from '../../components/ui';
import { CommitNumberInput, SavedNote, SettingRow, useSavedFlash } from './parts';

type Save = (patch: Partial<AppSettings>) => Promise<boolean>;

export function ImportSection({ settings, save }: { settings: AppSettings; save: Save }) {
  const [saved, flash] = useSavedFlash();
  const set = async (patch: Partial<AppSettings>) => {
    if (await save(patch)) flash();
  };
  return (
    <Panel title="Imports" actions={<SavedNote shown={saved} />}>
      <SettingRow
        first
        label="Smallest event to discover"
        description="Discovery skips events with fewer entrants than this. Upcoming events without a count yet still show, and imports by link are never filtered."
      >
        <CommitNumberInput value={settings.discoverMinEntrants} min={0} max={1024} suffix="entrants" width={150} onCommit={(v) => set({ discoverMinEntrants: v })} />
      </SettingRow>
      <SettingRow label="Include online tournaments" description="Show online events in discovery as well as offline ones.">
        <Switch checked={settings.discoverIncludeOnline} onChange={(e) => set({ discoverIncludeOnline: e.currentTarget.checked })} aria-label="Include online tournaments" />
      </SettingRow>
      <SettingRow label="Finalize tournaments automatically" description="Mark a tournament as final once every event is complete on start.gg, so it stops being refreshed.">
        <Switch checked={settings.autoFinalize} onChange={(e) => set({ autoFinalize: e.currentTarget.checked })} aria-label="Finalize tournaments automatically" />
      </SettingRow>
      <SettingRow label="Update rankings after imports" description="Rebuild the ratings of the games an import touched as soon as it finishes.">
        <Switch checked={settings.autoRecompute} onChange={(e) => set({ autoRecompute: e.currentTarget.checked })} aria-label="Update rankings after imports" />
      </SettingRow>
    </Panel>
  );
}

const ACTIVITY = [
  { value: '180', label: 'Last 6 months' },
  { value: '365', label: 'Last 12 months' },
  { value: '730', label: 'Last 2 years' },
  { value: '0', label: 'All time' },
];

export function RankingSection({ settings, save }: { settings: AppSettings; save: Save }) {
  const [saved, flash] = useSavedFlash();
  const status = useQuery(() => api.rankings.status(), [], ['rankings']);
  const set = async (patch: Partial<AppSettings>) => {
    if (await save(patch)) flash();
  };
  const rebuild = async () => {
    try {
      await api.rankings.recompute();
      notifyInfo('Rebuilding every game’s rankings. Follow it under Tasks.', 'Rebuild started');
    } catch (err) {
      notifyError(err, 'Couldn’t start the rebuild');
    }
  };
  const st = status.data;
  const activity = ACTIVITY.some((a) => a.value === String(settings.rankingActiveDays))
    ? String(settings.rankingActiveDays)
    : null;

  return (
    <Panel title="Rankings" actions={<SavedNote shown={saved} />}>
      <SettingRow
        first
        label="Active players"
        description="The rankings page starts by showing players who competed within this window. You can still change it there."
      >
        <Select
          data={ACTIVITY}
          value={activity}
          placeholder={`${settings.rankingActiveDays} days`}
          onChange={(v) => v && set({ rankingActiveDays: Number(v) })}
          allowDeselect={false}
          w={180}
          aria-label="Active players"
        />
      </SettingRow>
      <SettingRow label="Minimum sets" description="Players need at least this many sets in a game to get a rank in it.">
        <CommitNumberInput value={settings.rankingMinSets} min={0} max={200} suffix="sets" width={130} onCommit={(v) => set({ rankingMinSets: v })} />
      </SettingRow>
      <SettingRow
        label="Rating model"
        description={
          st ? (
            <>
              Version {st.modelVersion}.{' '}
              {st.computedAt ? (
                <span title={new Date(st.computedAt * 1000).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}>
                  Last rebuilt {relative(st.computedAt)}.
                </span>
              ) : (
                'Not built yet.'
              )}{' '}
              Rebuilding all games takes a minute or two and runs in the background.
            </>
          ) : (
            'Checking…'
          )
        }
      >
        <Group gap="xs" wrap="nowrap">
          {st?.needsRebuild && (
            <Badge color="gold" variant="light">
              Needs a rebuild
            </Badge>
          )}
          <Button variant={st?.needsRebuild ? 'filled' : 'default'} leftSection={<IconRefresh size={16} />} onClick={rebuild}>
            Rebuild all
          </Button>
        </Group>
      </SettingRow>
      {status.error && (
        <Text size="xs" c="red.4" mt={4}>
          {status.error}
        </Text>
      )}
    </Panel>
  );
}

export function GraphicsSection({ settings, save }: { settings: AppSettings; save: Save }) {
  const [saved, flash] = useSavedFlash();
  const pick = async () => {
    try {
      const folder = await api.games.pickFolder();
      if (folder && (await save({ flagsFolder: folder }))) flash();
    } catch (err) {
      notifyError(err);
    }
  };
  const reset = async () => {
    if (await save({ flagsFolder: '' })) flash();
  };
  return (
    <Panel title="Top 8 graphics" actions={<SavedNote shown={saved} />}>
      <SettingRow
        first
        label="Flags folder"
        description="Country flag pictures (named like Japan.png) used in Top 8 CSV exports. Without one, the app uses AFGC 2026 v2\Assets\flags in your Pictures folder if it exists, then its own copy. Posts use flag emoji either way."
      >
        <Group gap="xs" wrap="nowrap">
          <Text size="sm" c={settings.flagsFolder ? undefined : 'dimmed'} maw={260} truncate title={settings.flagsFolder}>
            {settings.flagsFolder || 'Automatic'}
          </Text>
          <Button variant="default" size="xs" onClick={pick}>
            Choose…
          </Button>
          {settings.flagsFolder && (
            <Button variant="subtle" size="xs" onClick={reset}>
              Use automatic
            </Button>
          )}
        </Group>
      </SettingRow>
    </Panel>
  );
}
