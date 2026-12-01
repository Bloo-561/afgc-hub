// src/renderer/legacy/CircuitTransfers.tsx
//
// A tour's tiebreak and declined-spot rules, on its settings strip:
//   Break ties        tied players are ordered by fewest counted results, then best placement tier by tier
//   Spots transfer    until a date, a direct spot that's declined or can't be used passes down as the tier
//                     says; one nobody in range can take joins the points spots (or the Last Chance Qualifier)
//   Declined          players who turned their Finals spot down (they come off the board)
import { useEffect, useState } from 'react';
import { Badge, Group, Select, Text, Tooltip } from '@mantine/core';
import { IconX } from '@tabler/icons-react';

interface Transfers {
  waived: Array<{ discriminator: string; name: string }>;
  extraPointSlots: number;
  extraLcqSlots: number;
  notes: string[];
}
const inv = <T,>(ch: string, ...a: unknown[]) => (window as any).afgc.invoke(ch, ...a) as Promise<T>;
const toDay = (s?: number | null) => (s ? new Date(s * 1000).toISOString().slice(0, 10) : '');

export default function CircuitTransfers({
  circuit,
  players,
  onChanged,
}: {
  circuit: any;
  /** The leaderboard (to pick who declined). */
  players: Array<{ discriminator: string; gamertag?: string; prefix?: string }>;
  /** Settings or the declined list changed: reload the tour and its leaderboard. */
  onChanged: () => void;
}) {
  const [t, setT] = useState<Transfers | null>(null);
  const load = () => inv<Transfers>('circuit:transfers', circuit.id).then(setT).catch(() => setT(null));
  useEffect(() => {
    void load();
  }, [circuit.id, circuit.tiebreak, circuit.transfer_deadline]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = async (setting: string, value: unknown) => {
    await (window as any).electronAPI.circuit.updateSetting(circuit.id, setting, value);
    onChanged();
  };
  const waive = async (disc: string, on: boolean) => {
    setT(await inv<Transfers>('circuit:setWaived', circuit.id, disc, on));
    onChanged();
  };
  const label: React.CSSProperties = { display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, opacity: 0.85 };
  const transfers = !!circuit.transfer_deadline;

  return (
    <>
      <Tooltip multiline w={340} label="Players tied on points are ordered by: fewest results counted, then the best placement at the top tier, then the next tier down. Off: ties are shown as ties.">
        <label style={label}>
          <input type="checkbox" checked={circuit.tiebreak === 'tiers'} onChange={(e) => void set('tiebreak', e.target.checked ? 'tiers' : '')} />
          Break ties
        </label>
      </Tooltip>
      <Tooltip
        multiline
        w={360}
        label="Until this date, a direct spot that's declined (or whose winner is already qualified) passes down as its tier says. If nobody in range can take it, it joins the points spots, or the Last Chance Qualifier on a tour without points. A spot earned after the date and declined goes to the Last Chance Qualifier."
      >
        <label style={label}>
          <input type="checkbox" checked={transfers} onChange={(e) => void set('transfer_deadline', e.target.checked ? Math.floor(Date.now() / 1000) + 90 * 86400 : null)} />
          Spots transfer{transfers ? ' until' : ''}
          {transfers && (
            <input
              type="date"
              value={toDay(circuit.transfer_deadline)}
              onChange={(e) => e.target.value && void set('transfer_deadline', Math.floor(new Date(`${e.target.value}T23:59:59Z`).getTime() / 1000))}
              style={{ background: 'transparent', color: 'inherit', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 4, padding: '2px 6px' }}
            />
          )}
        </label>
      </Tooltip>
      <Select
        size="xs"
        w={220}
        searchable
        clearable
        placeholder="A player declined their spot…"
        value={null}
        data={players.filter((p) => !t?.waived.some((w) => w.discriminator === String(p.discriminator))).map((p) => ({ value: String(p.discriminator), label: [p.prefix, p.gamertag].filter(Boolean).join(' ') || String(p.discriminator) }))}
        onChange={(v) => v && void waive(v, true)}
        comboboxProps={{ withinPortal: true }}
      />
      {(t?.waived.length || 0) > 0 && (
        <Group gap={6}>
          <Text size="xs" c="dimmed">
            Declined:
          </Text>
          {t!.waived.map((w) => (
            <Badge key={w.discriminator} size="sm" variant="light" color="gray" rightSection={<IconX size={11} style={{ cursor: 'pointer' }} onClick={() => void waive(w.discriminator, false)} />}>
              {w.name}
            </Badge>
          ))}
        </Group>
      )}
      {(t?.notes.length || 0) > 0 && (
        <Tooltip multiline w={380} label={t!.notes.join(' ')}>
          <Badge size="sm" variant="light" color="yellow">
            {[t!.extraPointSlots ? `+${t!.extraPointSlots} points spot${t!.extraPointSlots === 1 ? '' : 's'}` : '', t!.extraLcqSlots ? `+${t!.extraLcqSlots} LCQ spot${t!.extraLcqSlots === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ')}
          </Badge>
        </Tooltip>
      )}
    </>
  );
}
