// src/renderer/pages/HealthPage.tsx
//
// Data health: a checklist of gaps that quietly make graphics or rankings worse
// (blank flags, missing characters or art, events with no results or game,
// tournaments with no region, circuits with no logo, duplicate accounts,
// Liquipedia matches to confirm, tiers far from Liquipedia's). Each check lists
// the players / events involved; click one to open it and fix it there.
import { useState } from 'react';
import { Badge, Button, Collapse, Group, Loader, Stack, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconChevronRight, IconCircleCheck, IconRefresh } from '@tabler/icons-react';
import type { HealthCheck, HealthOpen } from '../../shared/api';
import { api } from '../lib/api';
import { useQuery } from '../lib/hooks';
import { num, relative } from '../lib/format';
import { Page, useApp } from '../lib/app-context';
import { EmptyState, PageHeader } from '../components/ui';

const SEVERITY = {
  high: { color: 'red', label: 'Fix soon' },
  medium: { color: 'gold', label: 'Worth fixing' },
  low: { color: 'gray', label: 'When you have time' },
} as const;

function useOpen() {
  const app = useApp();
  return (o: HealthOpen) => {
    if (o.kind === 'player') app.openPlayer(o.id, o.gameId);
    else if (o.kind === 'tournament') app.openTournament(o.id);
    else app.go(o.page as Page, o.params);
  };
}

function CheckCard({ c }: { c: HealthCheck }) {
  const [open, setOpen] = useState(false);
  const go = useOpen();
  const sev = SEVERITY[c.severity];
  const done = c.count === 0;
  return (
    <div className="panel" style={{ padding: 0, opacity: done ? 0.7 : 1 }}>
      <UnstyledButton onClick={() => !done && setOpen((v) => !v)} style={{ display: 'block', width: '100%', padding: '14px 18px', cursor: done ? 'default' : 'pointer' }}>
        <Group justify="space-between" wrap="nowrap" align="flex-start">
          <Group gap={10} wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
            {done ? (
              <IconCircleCheck size={20} color="var(--afgc-mint)" style={{ flexShrink: 0, marginTop: 2 }} />
            ) : open ? (
              <IconChevronDown size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            ) : (
              <IconChevronRight size={20} style={{ flexShrink: 0, marginTop: 2 }} />
            )}
            <div style={{ minWidth: 0 }}>
              <Group gap={8} wrap="nowrap">
                <Text fw={650}>{c.title}</Text>
                {!done && (
                  <Badge size="sm" color={sev.color} variant="light">
                    {sev.label}
                  </Badge>
                )}
              </Group>
              <Text size="sm" c="dimmed" mt={2} style={{ lineHeight: 1.45 }}>
                {done ? 'Nothing to fix.' : c.why}
              </Text>
              {!done && (
                <Text size="xs" c="azure.3" mt={4}>
                  How to fix: {c.fix}
                </Text>
              )}
            </div>
          </Group>
          <Text className="display num" fw={700} size="xl" c={done ? 'dimmed' : undefined} style={{ flexShrink: 0 }}>
            {num(c.count)}
          </Text>
        </Group>
      </UnstyledButton>
      <Collapse in={open}>
        <div style={{ borderTop: '1px solid var(--afgc-line-soft)', padding: '6px 10px 10px 46px', maxHeight: 360, overflow: 'auto' }}>
          {c.items.map((it, i) => (
            <Group key={i} gap={8} wrap="nowrap" justify="space-between" className="row-button" style={{ cursor: 'default' }}>
              <UnstyledButton onClick={() => go(it.open)} style={{ minWidth: 0, flex: 1 }}>
                <Text size="sm" fw={600} className="truncate">
                  {it.label}
                </Text>
                <Text size="xs" c="dimmed" className="truncate">
                  {it.sub}
                </Text>
              </UnstyledButton>
              <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
                {it.alt && (
                  <Button size="compact-xs" variant="subtle" onClick={() => go(it.alt!)}>
                    Older account
                  </Button>
                )}
                <Button size="compact-xs" variant="light" onClick={() => go(it.open)}>
                  Open
                </Button>
              </Group>
            </Group>
          ))}
          {c.count > c.items.length && (
            <Text size="xs" c="dimmed" mt={6}>
              Showing {c.items.length} of {num(c.count)}. Fix these and refresh to see the rest.
            </Text>
          )}
        </div>
      </Collapse>
    </div>
  );
}

export default function HealthPage() {
  const report = useQuery(() => api.dashboard.health(), [], ['tournaments', 'players', 'rankings', 'circuits', 'games']);
  const d = report.data;
  const open = d ? d.checks.filter((c) => c.count > 0) : [];
  return (
    <>
      <PageHeader
        title="Data health"
        subtitle={
          d
            ? open.length
              ? `${open.length} kind${open.length > 1 ? 's' : ''} of gaps that make graphics or rankings worse. Click one to see who or what, then open it to fix it. Checked ${relative(d.at)}.`
              : 'Everything checks out.'
            : 'Looking for gaps in your data…'
        }
        actions={
          <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={report.reload} loading={report.loading}>
            Check again
          </Button>
        }
      />
      {!d ? (
        report.error ? (
          <EmptyState title="Couldn’t run the checks">{report.error}</EmptyState>
        ) : (
          <Group justify="center" py="xl">
            <Loader />
          </Group>
        )
      ) : (
        <Stack gap="sm">
          {d.checks.map((c) => (
            <CheckCard key={c.id} c={c} />
          ))}
        </Stack>
      )}
    </>
  );
}
