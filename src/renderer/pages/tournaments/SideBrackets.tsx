// src/renderer/pages/tournaments/SideBrackets.tsx
//
// Side brackets: majors whose side events live on a separate start.gg tournament.
// Shows what's linked (main ← side), what looks like it should be, and links two by hand.
import { useMemo, useState } from 'react';
import { ActionIcon, Badge, Button, Group, Loader, Select, Text, Tooltip } from '@mantine/core';
import { IconArrowsExchange, IconLink, IconLinkOff, IconX } from '@tabler/icons-react';
import type { SideBracketTournament } from '../../../shared/api';
import { api } from '../../lib/api';
import { useQuery } from '../../lib/hooks';
import { formatDate, plural } from '../../lib/format';
import { notifyError, notifyOk, useApp } from '../../lib/app-context';
import { EmptyState } from '../../components/ui';

function Who({ t, role }: { t: SideBracketTournament; role: 'main' | 'side' }) {
  const app = useApp();
  return (
    <Group gap={8} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
      <Badge size="sm" variant="light" color={role === 'main' ? 'azure' : 'violet'} style={{ flexShrink: 0, width: 52 }}>
        {role === 'main' ? 'Main' : 'Side'}
      </Badge>
      <div style={{ minWidth: 0 }}>
        <Text size="sm" fw={600} className="truncate" style={{ cursor: 'pointer' }} onClick={() => app.openTournament(t.id)}>
          {t.name}
        </Text>
        <Text size="xs" c="dimmed">
          {[t.startAt ? formatDate(t.startAt) : '', plural(t.events, 'event')].filter(Boolean).join(' · ')}
        </Text>
      </div>
    </Group>
  );
}

const card: React.CSSProperties = { padding: '12px 14px', borderTop: '1px solid var(--afgc-line-soft)' };

export function SideBrackets() {
  const data = useQuery(() => api.tournaments.sideBrackets(), [], ['tournaments']);
  const [busy, setBusy] = useState<string | null>(null);
  const [main, setMain] = useState<string | null>(null);
  const [side, setSide] = useState<string | null>(null);

  const act = async (key: string, fn: () => Promise<{ ok: boolean; message: string }>) => {
    setBusy(key);
    try {
      const r = await fn();
      r.ok ? notifyOk(r.message) : notifyError(new Error(r.message));
      data.reload();
    } catch (e) {
      notifyError(e);
    } finally {
      setBusy(null);
    }
  };

  const options = useMemo(
    () => (data.data?.tournaments || []).map((t) => ({ value: String(t.id), label: t.startAt ? `${t.name} · ${formatDate(t.startAt)}` : t.name })),
    [data.data]
  );

  if (!data.data)
    return (
      <div className="panel">
        {data.error ? (
          <EmptyState title="Couldn’t load side brackets">{data.error}</EmptyState>
        ) : (
          <Group p="xl" justify="center">
            <Loader />
          </Group>
        )}
      </div>
    );
  const { linked, suggestions } = data.data;

  return (
    <>
      <Text size="sm" c="dimmed" mb="sm">
        Some majors put their side events on a separate start.gg tournament. Linked, the side tournament shows up inside the main one, refreshes with it,
        and its Top 8 graphics use the main tournament’s name and logo.
      </Text>

      {suggestions.length > 0 && (
        <div className="panel" style={{ marginBottom: 12 }}>
          <Group px={14} pt={12} pb={8} justify="space-between">
            <Text fw={650}>Possible side brackets</Text>
            <Text size="xs" c="dimmed">
              {plural(suggestions.length, 'suggestion')}
            </Text>
          </Group>
          {suggestions.map(({ side: s, main: m }) => (
            <Group key={s.id} style={card} wrap="nowrap" gap="md">
              <Who t={m} role="main" />
              <Who t={s} role="side" />
              <Group gap={6} wrap="nowrap">
                <Button size="xs" leftSection={<IconLink size={14} />} loading={busy === `l${s.id}`} onClick={() => act(`l${s.id}`, () => api.tournaments.link(s.id, m.id, true))}>
                  Link
                </Button>
                <Tooltip label="Link the other way round">
                  <ActionIcon variant="default" size="md" onClick={() => act(`l${s.id}`, () => api.tournaments.link(m.id, s.id, true))} aria-label="Link the other way round">
                    <IconArrowsExchange size={15} />
                  </ActionIcon>
                </Tooltip>
                <Tooltip label="Not side events of this tournament">
                  <ActionIcon variant="subtle" color="gray" size="md" onClick={() => act(`d${s.id}`, () => api.tournaments.dismissSideSuggestion(s.id))} aria-label="Dismiss">
                    <IconX size={15} />
                  </ActionIcon>
                </Tooltip>
              </Group>
            </Group>
          ))}
        </div>
      )}

      <div className="panel" style={{ marginBottom: 12 }}>
        <Group px={14} pt={12} pb={8} justify="space-between">
          <Text fw={650}>Linked</Text>
          <Text size="xs" c="dimmed">
            {plural(linked.length, 'tournament')}
          </Text>
        </Group>
        {linked.length === 0 ? (
          <Text size="sm" c="dimmed" px={14} pb={14}>
            Nothing linked yet.
          </Text>
        ) : (
          linked.map(({ main: m, sides }) => (
            <div key={m.id} style={card}>
              <Who t={m} role="main" />
              {sides.map((s) => (
                <Group key={s.id} wrap="nowrap" gap="md" mt={8} pl={24}>
                  <Who t={s} role="side" />
                  <Group gap={6} wrap="nowrap">
                    <Tooltip label={`Make ${s.name} the main tournament instead`} multiline w={220}>
                      <Button size="xs" variant="default" leftSection={<IconArrowsExchange size={14} />} loading={busy === `s${s.id}`} onClick={() => act(`s${s.id}`, () => api.tournaments.swapMain(s.id))}>
                        Swap
                      </Button>
                    </Tooltip>
                    <Button size="xs" variant="subtle" color="gray" leftSection={<IconLinkOff size={14} />} loading={busy === `u${s.id}`} onClick={() => act(`u${s.id}`, () => api.tournaments.link(s.id, null))}>
                      Unlink
                    </Button>
                  </Group>
                </Group>
              ))}
            </div>
          ))
        )}
      </div>

      <div className="panel" style={{ padding: 14 }}>
        <Text fw={650} mb={8}>
          Link two tournaments
        </Text>
        <Group wrap="nowrap" align="flex-end" gap="sm">
          <Select style={{ flex: 1 }} label="Main tournament" placeholder="The major" data={options} value={main} onChange={setMain} searchable clearable limit={50} />
          <Tooltip label="Swap">
            <ActionIcon
              variant="default"
              size="lg"
              mb={1}
              onClick={() => {
                setMain(side);
                setSide(main);
              }}
              aria-label="Swap main and side"
            >
              <IconArrowsExchange size={16} />
            </ActionIcon>
          </Tooltip>
          <Select style={{ flex: 1 }} label="Side tournament" placeholder="Its side events" data={options} value={side} onChange={setSide} searchable clearable limit={50} />
          <Button
            disabled={!main || !side || main === side}
            loading={busy === 'manual'}
            onClick={() =>
              act('manual', async () => {
                const r = await api.tournaments.link(Number(side), Number(main), true);
                if (r.ok) {
                  setMain(null);
                  setSide(null);
                }
                return r;
              })
            }
          >
            Link
          </Button>
        </Group>
      </div>
    </>
  );
}
