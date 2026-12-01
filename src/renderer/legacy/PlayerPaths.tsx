// src/renderer/legacy/PlayerPaths.tsx
//
// Circuits → How to qualify → "A player's ways in": pick anyone with tour results or registered
// for an event that's left, and see every way they can still get to Finals: direct spots
// (and whether they're registered), what each placement is worth in counted points and where it
// would put them today, pairs of results when one isn't enough, the regional point leader spot
// and the Last Chance Qualifier.
import { useEffect, useMemo, useState } from 'react';
import { Badge, Group, Loader, Select, Stack, Table, Text, Tooltip } from '@mantine/core';
import { IconCheck, IconQuestionMark, IconTrophy, IconX } from '@tabler/icons-react';
import { tourRegion } from '../lib/regions';
import { notifyError } from '../lib/app-context';

const inv = <T,>(ch: string, ...a: unknown[]) => (window as any).afgc.invoke(ch, ...a) as Promise<T>;
const day = (s: number) => (s ? new Date(s * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : 'TBA');
const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
const pct = (x: number | null | undefined) => (x == null ? '' : x >= 0.995 ? '99%+' : x < 0.005 && x > 0 ? '<1%' : `${Math.round(x * 100)}%`);

type Standing = { rank: number; global: 'in' | 'tie' | 'out'; regional: 'in' | 'tie' | 'out' };
interface Opt { placement: string; points: number; gain: number; newTotal: number; rankToday: number; global: Standing['global']; regional: Standing['regional']; verdict?: 'locks' | 'in' | 'help' | 'no'; note?: string }
interface Ev {
  eventId: number;
  name: string;
  tier: string;
  startAt: number;
  registered: boolean | null;
  registrationFinal: boolean;
  registeredCount: number | null;
  direct: { slots: number; cascadeTo: number | null } | null;
  options: Opt[];
  bestTier: number;
}
interface Paths {
  name: string;
  hasPoints: boolean;
  topN: number;
  total: number;
  region: string;
  qualified: boolean;
  qualifiedAt: string[];
  today: Standing;
  cutoff: number;
  counted: Array<{ tier: string; total: number; best: number; results: string[] }>;
  regionLeader: { name: string; points: number } | null;
  regionalSlots: number;
  events: Ev[];
  combos: Array<{ parts: Array<{ event: string; placement: string }>; newTotal: number; rankToday: number }>;
  lcq: { label: string; event: string } | null;
  odds: { odds: number; overall: number | null; regional: number | null; status: string } | null;
  registrationsUnavailable: boolean;
}

function RegBadge({ e }: { e: Ev }) {
  if (e.eventId <= 0) return <Badge size="xs" variant="outline" color="gray">No start.gg page yet</Badge>;
  if (e.registered === null)
    return (
      <Badge size="xs" variant="outline" color="gray" leftSection={<IconQuestionMark size={10} />}>
        Registration unknown
      </Badge>
    );
  return e.registered ? (
    <Badge size="xs" color="teal" leftSection={<IconCheck size={10} />}>
      Registered
    </Badge>
  ) : (
    <Badge size="xs" color={e.registrationFinal ? 'red' : 'orange'} variant="light" leftSection={<IconX size={10} />}>
      {e.registrationFinal ? 'Not registered (closed)' : 'Not registered yet'}
    </Badge>
  );
}

export default function PlayerPaths({ circuitId, slots }: { circuitId: number; slots: number }) {
  const [players, setPlayers] = useState<Array<{ disc: string; name: string; points: number; qualified: boolean; registeredOnly?: boolean }> | null>(null);
  const [disc, setDisc] = useState<string | null>(null);
  const [paths, setPaths] = useState<Paths | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setPlayers(null);
    setDisc(null);
    setPaths(null);
    inv<any[]>('circuit:pathPlayers', circuitId)
      .then((l) => setPlayers(l || []))
      .catch((e) => {
        setPlayers([]);
        notifyError(e);
      });
  }, [circuitId]);

  useEffect(() => {
    if (!disc) return;
    let live = true;
    setBusy(true);
    inv<Paths>('circuit:playerPaths', circuitId, slots, disc)
      .then((p) => live && setPaths(p))
      .catch(notifyError)
      .finally(() => live && setBusy(false));
    return () => {
      live = false;
    };
  }, [circuitId, slots, disc]);

  const data = useMemo(() => {
    const l = players || [];
    const group = (label: string, f: (p: (typeof l)[number]) => boolean) => ({
      group: label,
      items: l.filter(f).map((p) => ({ value: p.disc, label: p.points ? `${p.name} (${p.points} pts)` : p.name })),
    });
    return [group('Qualified', (p) => p.qualified), group('On the tour', (p) => !p.qualified && !p.registeredOnly), group('Registered for an event left', (p) => !!p.registeredOnly)].filter((g) => g.items.length);
  }, [players]);

  return (
    <Stack gap="sm">
      <Group gap="sm" align="flex-end">
        <Select
          label="A player's ways in"
          description="Anyone with tour results, or registered for an event that's left"
          placeholder={players === null ? 'Loading players (and registrations)…' : 'Pick a player'}
          data={data}
          value={disc}
          onChange={setDisc}
          searchable
          clearable
          nothingFoundMessage="Nobody by that name"
          w={360}
          disabled={players === null}
        />
        {busy && <Loader size="sm" />}
      </Group>
      {paths && !busy && <PathsView p={paths} />}
    </Stack>
  );
}

function PathsView({ p }: { p: Paths }) {
  const box = { border: '1px solid var(--afgc-line-soft, #2a3350)', borderRadius: 10, padding: 12 } as const;
  const direct = p.events.filter((e) => e.direct);
  const pointsEvents = p.events.filter((e) => e.options.length);
  const ways: React.ReactNode[] = [];

  if (p.qualified) {
    return (
      <div style={box}>
        <Group gap={8}>
          <IconTrophy size={18} color="#f2c14e" />
          <Text fw={700}>{p.name} is already qualified</Text>
        </Group>
        <Text size="sm" mt={4}>
          Through {p.qualifiedAt.join(', ') || 'a direct spot'}.
        </Text>
      </div>
    );
  }

  // Direct spots
  if (direct.length)
    ways.push(
      <div key="direct" style={box}>
        <Text fw={700} mb={4}>
          Take a direct spot
        </Text>
        <Table verticalSpacing={4} fz="sm">
          <Table.Tbody>
            {direct.map((e) => (
              <Table.Tr key={e.eventId}>
                <Table.Td style={{ width: '34%' }}>
                  <Text size="sm" fw={600}>
                    {e.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {day(e.startAt)} · {e.tier}
                  </Text>
                </Table.Td>
                <Table.Td>
                  {e.direct!.slots > 1 ? `Finish top ${e.direct!.slots}` : 'Win it'}
                  {e.direct!.cascadeTo && e.direct!.cascadeTo > e.direct!.slots ? (
                    <Text span size="xs" c="dimmed">
                      {' '}
                      ({e.direct!.cascadeTo >= 999 ? 'lower can still do it if the players above are already qualified' : `down to ${ord(e.direct!.cascadeTo)} can do it if the players above are already qualified`})
                    </Text>
                  ) : null}
                </Table.Td>
                <Table.Td style={{ width: 190 }}>
                  <RegBadge e={e} />
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </div>
    );

  // Points
  if (p.hasPoints && p.topN) {
    const single = pointsEvents
      .map((e) => ({ e, o: [...e.options].reverse().find((o) => o.global === 'in') || null }))
      .filter((x) => x.o);
    ways.push(
      <div key="points" style={box}>
        <Text fw={700} mb={2}>
          Get into the top {p.topN} on points
        </Text>
        <Text size="sm" mb={8}>
          {p.total} points now
          {p.today.global === 'in'
            ? `, ${ord(p.today.rank)}: in a points spot if the tour ended today.`
            : `, ${ord(p.today.rank)}. The ${ord(p.topN)} place has ${p.cutoff}, so ${Math.max(1, p.cutoff - p.total + 1)} more counted points pass it (if nobody above scores).`}
        </Text>
        {single.length > 0 && (
          <Text size="sm" mb={6}>
            <b>One result does it today:</b> {single.map(({ e, o }) => `${o!.placement} or better at ${e.name}`).join(' · ')}
          </Text>
        )}
        {pointsEvents.some((e) => e.options.some((o) => o.verdict === 'locks')) && (
          <Text size="sm" mb={6}>
            <b>Locks it, whatever anyone else does:</b>{' '}
            {pointsEvents
              .map((e) => ({ e, o: [...e.options].reverse().find((o) => o.verdict === 'locks') }))
              .filter((x) => x.o)
              .map(({ e, o }) => `${o!.placement} or better at ${e.name}`)
              .join(' · ')}
          </Text>
        )}
        {p.combos.length > 0 && (
          <Text size="sm" mb={6}>
            <b>Two results do it today:</b> {p.combos.map((c) => c.parts.map((x) => `${x.placement} at ${x.event}`).join(' + ') + ` (${c.newTotal} pts)`).join(' · ')}
          </Text>
        )}
        {!single.length && !p.combos.length && p.today.global !== 'in' && (
          <Text size="sm" c="dimmed" mb={6}>
            No one or two results from the events left get there on today's numbers.
          </Text>
        )}
        <Table withTableBorder verticalSpacing={3} fz="xs">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Event left</Table.Th>
              <Table.Th>Registration</Table.Th>
              <Table.Th>What each placement adds (counted) → where it puts you today</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {pointsEvents.map((e) => (
              <Table.Tr key={e.eventId}>
                <Table.Td style={{ width: 200 }}>
                  <Text size="xs" fw={600}>
                    {e.name}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {day(e.startAt)} · {e.tier}
                    {e.bestTier ? ` · best ${e.bestTier} count` : ''}
                  </Text>
                </Table.Td>
                <Table.Td style={{ width: 160 }}>
                  <RegBadge e={e} />
                </Table.Td>
                <Table.Td>
                  <Group gap={4}>
                    {e.options.map((o) => (
                      <Tooltip key={o.placement} label={`${o.placement}: ${o.points} points, ${o.gain ? `+${o.gain} counted (only your best ${e.bestTier || 'results'} count)` : 'adds nothing (your counted results are already better)'} → ${o.newTotal}, ${ord(o.rankToday)} today.${o.note ? ` ${o.note}` : ''}`} multiline maw={420}>
                        <Badge
                          size="sm"
                          radius="sm"
                          variant={o.verdict ? (o.verdict === 'locks' ? 'filled' : 'light') : o.global === 'in' ? 'filled' : 'light'}
                          color={o.verdict ? { locks: 'teal', in: 'yellow', help: 'blue', no: 'dark' }[o.verdict] : o.global === 'in' ? 'teal' : o.global === 'tie' ? 'yellow' : o.regional === 'in' ? 'blue' : o.gain ? 'gray' : 'dark'}
                        >
                          {o.placement} +{o.gain} → {o.verdict ? { locks: 'locks it', in: 'in, not safe', help: 'needs help', no: 'not enough' }[o.verdict] : ord(o.rankToday)}
                        </Badge>
                      </Tooltip>
                    ))}
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        <Text size="xs" c="dimmed" mt={6}>
          With everyone else counted (who's registered, every event left): green = locks a Finals spot whatever anyone else does, yellow = in as things stand but someone can still take it, blue = only enough with help from other results, dark = not enough. Hover a result to see who and how.
        </Text>
        {p.counted.length > 0 && (
          <Text size="xs" c="dimmed" mt={4}>
            Counting now: {p.counted.map((c) => `${c.tier} ${c.total} (${c.results.join(', ')})`).join(' · ')}
          </Text>
        )}
      </div>
    );
  }

  // Regional leader
  if (p.regionalSlots > 0 && p.region)
    ways.push(
      <div key="regional" style={box}>
        <Text fw={700} mb={2}>
          Be the {tourRegion(p.region) || p.region} point leader
        </Text>
        <Text size="sm">
          {p.today.regional === 'in'
            ? `${p.name} leads ${tourRegion(p.region) || p.region} among players not already in: that spot is theirs if the tour ended today.`
            : p.regionLeader
              ? `${p.regionLeader.name} leads ${tourRegion(p.region) || p.region} with ${p.regionLeader.points}; ${Math.max(1, p.regionLeader.points - p.total + 1)} more counted points would pass them (if they don't score).`
              : `Nobody leads ${tourRegion(p.region) || p.region} yet: scoring any points would.`}
        </Text>
      </div>
    );

  if (p.lcq)
    ways.push(
      <div key="lcq" style={box}>
        <Text fw={700} mb={2}>
          {p.lcq.label}
        </Text>
        <Text size="sm">Last chance{p.lcq.event ? ` at ${p.lcq.event}` : ''}: open to anyone who isn't qualified by then.</Text>
      </div>
    );

  return (
    <Stack gap="sm">
      <Group gap="sm">
        <Text fw={700} size="lg">
          {p.name}
        </Text>
        {p.region && <Badge variant="outline">{tourRegion(p.region) || p.region}</Badge>}
        {p.hasPoints && <Badge variant="light">{p.total} pts · {ord(p.today.rank)}</Badge>}
        {p.odds && (
          <Tooltip label="From the Qualification tab's simulation (registrations, attendance and ratings)">
            <Badge variant="light" color="grape">
              Chance of a top {p.topN || ''} spot: {pct(p.odds.odds)}
              {p.odds.regional ? ` · regional ${pct(p.odds.regional)}` : ''}
            </Badge>
          </Tooltip>
        )}
      </Group>
      {p.registrationsUnavailable && (
        <Text size="xs" c="orange">
          Couldn't read registrations from start.gg (token?), so registration shows as unknown.
        </Text>
      )}
      {ways.length ? ways : <Text size="sm" c="dimmed">No events left on this tour, so there's no way in left for {p.name}.</Text>}
    </Stack>
  );
}
