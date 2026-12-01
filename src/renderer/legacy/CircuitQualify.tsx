// src/renderer/legacy/CircuitQualify.tsx
//
// Circuits → "How to qualify": the tour's rules in plain words, worked out from how the tour is
// set up in the app (direct-qualifying tiers and their pass-down, points table and best-of
// limits, top N on points, regional leaders, region caps, Last Chance Qualifier), with every
// qualifying event, its date and who already took its spot. "Copy as text" gives the same for a post.
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Group, Loader, Stack, Table, Text, Title } from '@mantine/core';
import { IconCopy, IconTrophy } from '@tabler/icons-react';
import { tourRegion } from '../lib/regions';
import { notifyError, notifyOk } from '../lib/app-context';
import PlayerPaths from './PlayerPaths';

interface Tour {
  event_id: number;
  tier_name: string;
  region: string;
  event_name: string;
  tournament_name: string;
  start_at: number;
  end_at?: number;
}
interface AutoQ {
  enabled: boolean;
  cascadeDepth: number | null;
  slots?: number;
}
interface PointsRow {
  tier_name: string;
  best_limit: number;
  placement: string;
  points: number;
  tier_order: number;
  placement_order: number;
}
interface RegionRule {
  region_name: string;
  max_events: number;
  tier_group: string | null;
}

const NO_LIMIT = 999;
const REGIONS = ['Asia', 'Oceania', 'EMEA', 'NA', 'LATAM'];
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const day = (s: number) => (s ? new Date(s * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date TBA');
const series = (t: Tour) => (t.tournament_name || t.event_name || '').trim();

function finalsName(c: any): string {
  const note = String(c?.qualify_note || '').replace(/^qualif(y|ies)\s+(for|to)\s+/i, '').trim();
  if (note) return note;
  if (/pro.?bending/i.test(c?.name || '')) return 'Pro Bending Circuit Finals';
  if (/arc world tour/i.test(c?.name || '')) return 'Arc World Tour Finals';
  return 'the finals';
}

function passDown(c: AutoQ): string {
  const d = c.cascadeDepth;
  if (!d) return "If that player already qualified, the spot isn't passed on.";
  if (d >= NO_LIMIT) return 'If a spot goes to someone already qualified, it passes to the next-best finisher who isn’t, as far down as needed.';
  return `If a spot goes to someone already qualified, it passes to the next-best finisher who isn’t, down to ${ord(d)} place.`;
}

export default function CircuitQualify({ circuit, tournaments, usesRegions }: { circuit: any; tournaments: Tour[]; usesRegions: boolean }) {
  const [points, setPoints] = useState<PointsRow[] | null>(null);
  const [autoQ, setAutoQ] = useState<Record<string, AutoQ>>({});
  const [rules, setRules] = useState<RegionRule[]>([]);
  const [board, setBoard] = useState<any[]>([]);

  useEffect(() => {
    if (!circuit?.id) return;
    let live = true;
    const api = (window as any).electronAPI.circuit;
    Promise.all([
      api.getPointsConfig(circuit.id).catch(() => []),
      api.getTierAutoQualify(circuit.id).catch(() => ({})),
      api.getRegionRules(circuit.id).catch(() => []),
      api.getLeaderboard(circuit.id).catch(() => []),
    ])
      .then(([p, a, r, b]) => {
        if (!live) return;
        setPoints(p || []);
        setAutoQ(a || {});
        setRules(r || []);
        setBoard(b || []);
      })
      .catch(notifyError);
    return () => {
      live = false;
    };
  }, [circuit?.id, tournaments.length]);

  const now = Date.now() / 1000;
  const finals = finalsName(circuit);
  const hasPoints = !!circuit?.has_points;
  const topN = hasPoints ? Number(circuit?.qualification_limit) || 0 : 0;
  const regional = usesRegions && !!circuit?.regional_leaders;

  // Who took each event's direct spot(s).
  const qualifiedAt = useMemo(() => {
    const m = new Map<number, string[]>();
    for (const p of board) {
      for (const e of p.events || []) {
        if (!e.auto_qualified) continue;
        const name = [p.prefix, p.gamertag].filter(Boolean).join(' ');
        m.set(e.event_id, [...(m.get(e.event_id) || []), name]);
      }
    }
    return m;
  }, [board]);

  const aqTiers = Object.entries(autoQ).filter(([tier, v]) => v.enabled && tournaments.some((t) => t.tier_name === tier));
  const aqSpots = aqTiers.reduce((n, [tier, v]) => n + tournaments.filter((t) => t.tier_name === tier).length * (v.slots || 1), 0);
  const padLabel = String(circuit?.graphic_pad_label || '').trim();
  const padEvent = String(circuit?.graphic_pad_event || '').trim();
  const lcq = !hasPoints && padLabel ? Math.max(0, (Number(circuit?.graphic_aq_slots) || 0) - aqSpots) : 0;
  const total = aqSpots + topN + (regional ? REGIONS.length : 0) + lcq;

  // Points table: placements down the side, tiers across.
  const pointTiers = useMemo(() => {
    const byTier = new Map<string, { order: number; best: number; rows: PointsRow[] }>();
    for (const r of points || []) {
      if (!(r.points > 0)) continue;
      const t = byTier.get(r.tier_name) || { order: r.tier_order, best: r.best_limit, rows: [] };
      t.rows.push(r);
      byTier.set(r.tier_name, t);
    }
    return [...byTier.entries()].sort((a, b) => a[1].order - b[1].order);
  }, [points]);
  const placements = useMemo(() => {
    const seen = new Map<string, number>();
    for (const [, t] of pointTiers) for (const r of t.rows) if (!seen.has(r.placement)) seen.set(r.placement, r.placement_order);
    return [...seen.entries()].sort((a, b) => a[1] - b[1]).map(([p]) => p);
  }, [pointTiers]);

  // Region caps, joined when every region has the same cap ("4★: at most 2 events from one region").
  const caps = useMemo(() => {
    const byTier = new Map<string, Set<number>>();
    for (const r of rules) byTier.set(r.tier_group || 'Any tier', (byTier.get(r.tier_group || 'Any tier') || new Set()).add(r.max_events));
    return [...byTier.entries()].map(([tier, s]) => `${tier}: at most ${[...s].join(' / ')} event${Math.max(...s) === 1 ? '' : 's'} from any one region count.`);
  }, [rules]);

  // If it ended today (points list, people who didn't qualify directly).
  const onPoints = useMemo(
    () =>
      board
        .filter((p) => !p.autoQualified && p.totalPoints > 0)
        .slice(0, topN)
        .map((p) => [p.prefix, p.gamertag].filter(Boolean).join(' ')),
    [board, topN]
  );

  const text = useMemo(() => {
    const lines: string[] = [`HOW TO QUALIFY: ${circuit?.name || ''}`, `${total} spot${total === 1 ? '' : 's'} at ${finals}.`, ''];
    aqTiers.forEach(([tier, v]) => {
      const evs = tournaments.filter((t) => t.tier_name === tier).sort((a, b) => (a.start_at || 0) - (b.start_at || 0));
      lines.push(`${(v.slots || 1) > 1 ? `Top ${v.slots}` : 'Win'} at a ${tier} event (${evs.length * (v.slots || 1)} spot${evs.length * (v.slots || 1) === 1 ? '' : 's'}). ${passDown(v)}`);
      evs.forEach((t) => lines.push(`  • ${series(t)} (${day(t.start_at)})${qualifiedAt.get(t.event_id)?.length ? `: ${qualifiedAt.get(t.event_id)!.join(', ')}` : ''}`));
      lines.push('');
    });
    if (topN) {
      lines.push(`Top ${topN} on points${circuit?.end_date ? ` when the tour ends (${day(circuit.end_date)})` : ''}.${circuit?.exclude_auto_qualified_from_points ? ' Players who already qualified are skipped, so the spot goes to the next player.' : ''}`);
      pointTiers.forEach(([tier, t]) => lines.push(`  • ${tier}: ${t.rows.map((r) => `${r.placement} ${r.points}`).join(', ')}${t.best ? ` (best ${t.best} count)` : ''}`));
      caps.forEach((c) => lines.push(`  • ${c}`));
      lines.push('');
    }
    if (regional) lines.push(`Regional point leaders: the best player on points from each region (${REGIONS.join(', ')}) who isn't already in.`, '');
    if (lcq) lines.push(`${lcq} spot${lcq === 1 ? '' : 's'} at the ${padLabel}${padEvent ? ` at ${padEvent}` : ''}.`);
    return lines.join('\n').trim();
  }, [circuit, total, finals, aqTiers, tournaments, qualifiedAt, topN, pointTiers, caps, regional, lcq, padLabel, padEvent]);

  if (points === null) return <Loader size="sm" />;

  const box = { border: '1px solid var(--afgc-line-soft, #2a3350)', borderRadius: 10, padding: 14 } as const;
  let step = 0;
  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start">
        <div>
          <Title order={3}>
            {total} spot{total === 1 ? '' : 's'} at {finals}
          </Title>
          <Text size="sm" c="dimmed">
            Worked out from how this tour is set up here (tiers, points and spots). Change those and this page follows.
          </Text>
        </div>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconCopy size={14} />}
          onClick={() =>
            navigator.clipboard
              .writeText(text)
              .then(() => notifyOk('Copied the rules as text'))
              .catch(notifyError)
          }
        >
          Copy as text
        </Button>
      </Group>

      <div style={{ ...box, borderColor: 'var(--mantine-color-pink-6, #e64980)' }}>
        <PlayerPaths circuitId={circuit.id} slots={Number(circuit?.qualification_limit) || 0} />
      </div>

      {aqTiers.map(([tier, v]) => {
        const evs = tournaments.filter((t) => t.tier_name === tier).sort((a, b) => (a.start_at || 0) - (b.start_at || 0));
        const n = evs.length * (v.slots || 1);
        step += 1;
        return (
          <div key={tier} style={box}>
            <Group gap={8} mb={4}>
              <Badge variant="filled" color="yellow" radius="sm">
                Way {step}
              </Badge>
              <Text fw={700}>
                {(v.slots || 1) > 1 ? `Finish top ${v.slots}` : 'Win'} a {tier} event
              </Text>
              <Text size="sm" c="dimmed">
                {n} spot{n === 1 ? '' : 's'}, {(v.slots || 1) > 1 ? `${v.slots} per event` : 'one per event'}
              </Text>
            </Group>
            <Text size="sm" mb={8}>
              That qualifies you straight away. {passDown(v)}
            </Text>
            <Table verticalSpacing={4} fz="sm">
              <Table.Tbody>
                {evs.map((t) => {
                  const who = qualifiedAt.get(t.event_id) || [];
                  const done = (t.end_at || t.start_at || 0) && (t.end_at || t.start_at) < now;
                  return (
                    <Table.Tr key={t.event_id}>
                      <Table.Td style={{ width: '40%' }}>{series(t)}</Table.Td>
                      <Table.Td style={{ width: 130 }} c="dimmed">
                        {day(t.start_at)}
                      </Table.Td>
                      <Table.Td>
                        {who.length ? (
                          <Group gap={6}>
                            <IconTrophy size={14} color="#f2c14e" />
                            <Text size="sm" fw={600}>
                              {who.join(', ')}
                            </Text>
                          </Group>
                        ) : (
                          <Text size="sm" c="dimmed">
                            {done ? 'Waiting for results' : 'Open'}
                          </Text>
                        )}
                      </Table.Td>
                    </Table.Tr>
                  );
                })}
              </Table.Tbody>
            </Table>
          </div>
        );
      })}

      {topN > 0 && (
        <div style={box}>
          <Group gap={8} mb={4}>
            <Badge variant="filled" color="yellow" radius="sm">
              Way {++step}
            </Badge>
            <Text fw={700}>Top {topN} on points</Text>
            <Text size="sm" c="dimmed">
              {topN} spots{circuit?.end_date ? `, when the tour ends (${day(circuit.end_date)})` : ''}
            </Text>
          </Group>
          <Text size="sm" mb={8}>
            Placing at tour events earns points; only your best results in each tier count.
            {circuit?.exclude_auto_qualified_from_points ? ' Players who already qualified are skipped, so their place goes to the next player on the list.' : ''}
          </Text>
          {pointTiers.length > 0 && (
            <Table withTableBorder withColumnBorders verticalSpacing={4} fz="sm" mb={8} style={{ maxWidth: 140 + pointTiers.length * 110 }}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Place</Table.Th>
                  {pointTiers.map(([tier]) => (
                    <Table.Th key={tier}>{tier}</Table.Th>
                  ))}
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {placements.map((pl) => (
                  <Table.Tr key={pl}>
                    <Table.Td fw={600}>{pl}</Table.Td>
                    {pointTiers.map(([tier, t]) => (
                      <Table.Td key={tier}>{t.rows.find((r) => r.placement === pl)?.points ?? '–'}</Table.Td>
                    ))}
                  </Table.Tr>
                ))}
                <Table.Tr>
                  <Table.Td c="dimmed">Counts</Table.Td>
                  {pointTiers.map(([tier, t]) => (
                    <Table.Td key={tier} c="dimmed">
                      {t.best ? `best ${t.best}` : 'all'}
                    </Table.Td>
                  ))}
                </Table.Tr>
              </Table.Tbody>
            </Table>
          )}
          {caps.map((c) => (
            <Text key={c} size="sm">
              • {c}
            </Text>
          ))}
          {onPoints.length > 0 && (
            <Text size="sm" mt={6} c="dimmed">
              If it ended today: {onPoints.join(', ')}.
            </Text>
          )}
        </div>
      )}

      {regional && (
        <div style={box}>
          <Group gap={8} mb={4}>
            <Badge variant="filled" color="yellow" radius="sm">
              Way {++step}
            </Badge>
            <Text fw={700}>Regional point leader</Text>
            <Text size="sm" c="dimmed">
              {REGIONS.length} spots, one per region
            </Text>
          </Group>
          <Text size="sm">
            The best player on points from each region ({REGIONS.join(', ')}) who isn't already in qualifies too. Your region comes from your country
            {board.some((p) => p.regionalLeader) ? ` (right now: ${board.filter((p) => p.regionalLeader).map((p) => `${tourRegion(p.mainRegion) || p.mainRegion} ${p.gamertag}`).join(', ')})` : ''}.
          </Text>
        </div>
      )}

      {lcq > 0 && (
        <div style={box}>
          <Group gap={8} mb={4}>
            <Badge variant="filled" color="yellow" radius="sm">
              Way {++step}
            </Badge>
            <Text fw={700}>{padLabel}</Text>
            <Text size="sm" c="dimmed">
              {lcq} spot{lcq === 1 ? '' : 's'}
              {padEvent ? `, at ${padEvent}` : ''}
            </Text>
          </Group>
          <Text size="sm">The last chance: whoever hasn't qualified yet can take {lcq === 1 ? 'the final spot' : `one of the last ${lcq} spots`} there.</Text>
        </div>
      )}

      {!aqTiers.length && !topN && !lcq && (
        <Text size="sm" c="dimmed">
          This tour has no qualifying rules set yet: give its tiers direct spots (the tier's settings) or points, and they'll show here.
        </Text>
      )}
    </Stack>
  );
}
