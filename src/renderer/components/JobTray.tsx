// src/renderer/components/JobTray.tsx
import { useEffect, useRef } from 'react';
import { ActionIcon, Badge, Button, Group, Indicator, Loader, Popover, Progress, ScrollArea, Stack, Text, Tooltip } from '@mantine/core';
import { IconChecks, IconPlayerStop, IconListCheck } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import type { Job } from '../../shared/api';
import { api } from '../lib/api';
import { useJobs } from '../lib/hooks';
import { relative } from '../lib/format';

function JobRow({ job }: { job: Job }) {
  const pct = job.total > 0 ? Math.min(100, (job.current / job.total) * 100) : job.status === 'done' ? 100 : 0;
  const running = job.status === 'running' || job.status === 'queued';
  const color = job.status === 'failed' ? 'red' : job.status === 'done' ? 'mint' : job.status === 'cancelled' ? 'gray' : 'burst';
  return (
    <Stack gap={6} p="xs" style={{ borderBottom: '1px solid var(--afgc-line-soft)' }}>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Text size="sm" fw={600} className="truncate" style={{ minWidth: 0 }}>
          {job.title}
        </Text>
        {running ? (
          <Tooltip label="Stop">
            <ActionIcon size="sm" variant="subtle" color="gray" onClick={() => api.jobs.cancel(job.id)} aria-label="Stop job">
              <IconPlayerStop size={14} />
            </ActionIcon>
          </Tooltip>
        ) : (
          <Badge size="xs" color={color}>
            {job.status === 'done' ? 'Done' : job.status === 'failed' ? 'Failed' : 'Stopped'}
          </Badge>
        )}
      </Group>
      {running && <Progress value={job.total ? pct : 100} animated={!job.total} striped={!job.total} size="sm" color="burst" />}
      <Text size="xs" c={job.status === 'failed' ? 'red.4' : 'dimmed'} lineClamp={2}>
        {job.status === 'queued' ? 'Waiting for the current start.gg job to finish…' : job.message}
        {job.total > 0 && running ? ` (${job.current}/${job.total})` : ''}
      </Text>
      {!running && job.finishedAt && (
        <Text size="xs" c="dimmed">
          Finished {relative(job.finishedAt)}
        </Text>
      )}
    </Stack>
  );
}

export function JobTray() {
  const jobs = useJobs();
  const active = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  const seen = useRef(new Map<string, Job['status']>());

  // Toast when a job finishes.
  useEffect(() => {
    for (const j of jobs) {
      const before = seen.current.get(j.id);
      if (before && before !== j.status && (j.status === 'done' || j.status === 'failed')) {
        notifications.show({
          title: j.status === 'done' ? j.title : `${j.title} failed`,
          message: j.status === 'done' ? j.message || 'Finished' : j.error || j.message,
          color: j.status === 'done' ? 'mint' : 'red',
          autoClose: j.status === 'done' ? 4000 : 9000,
        });
      }
      seen.current.set(j.id, j.status);
    }
  }, [jobs]);

  return (
    <Popover width={380} position="bottom-end" shadow="md">
      <Popover.Target>
        <Indicator disabled={!active.length} label={active.length} size={16} color="burst" offset={4}>
          <Button
            variant={active.length ? 'light' : 'subtle'}
            color={active.length ? 'burst' : 'gray'}
            leftSection={active.length ? <Loader size={14} color="burst" /> : <IconListCheck size={16} />}
            aria-label="Background tasks"
          >
            {active.length ? active[0].title.slice(0, 26) + (active[0].title.length > 26 ? '…' : '') : 'Tasks'}
          </Button>
        </Indicator>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        <Group justify="space-between" px="sm" py={8} style={{ borderBottom: '1px solid var(--afgc-line)' }}>
          <Text fw={650} className="display">
            Background tasks
          </Text>
          <Button size="compact-xs" variant="subtle" color="gray" leftSection={<IconChecks size={14} />} onClick={() => api.jobs.clearFinished()}>
            Clear finished
          </Button>
        </Group>
        <ScrollArea.Autosize mah={420}>
          {jobs.length === 0 ? (
            <Text size="sm" c="dimmed" p="md">
              Imports, updates and ranking rebuilds run here so you can keep working.
            </Text>
          ) : (
            jobs.map((j) => <JobRow key={j.id} job={j} />)
          )}
        </ScrollArea.Autosize>
      </Popover.Dropdown>
    </Popover>
  );
}
