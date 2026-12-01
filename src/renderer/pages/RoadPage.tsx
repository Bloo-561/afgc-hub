// src/renderer/pages/RoadPage.tsx
//
// Graphics → "Road to…": a tour's deciding event and what each player whose spot depends on
// it needs. "Work it out" plays out every top 3 there with the tour's rules and writes the
// conditions; you pick who goes on the graphic (two main cards, up to two knock-on cards) and
// change any words. Saved per tour.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActionIcon, Badge, Button, Group, Loader, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconPlus, IconRefresh, IconTrash } from '@tabler/icons-react';
import type { StudioArt, StudioAssetRequest, StudioLeaderboard, StudioRosterEntry } from '../../shared/studio';
import { Panel } from '../components/ui';
import { notifyError } from '../lib/app-context';
import CharacterPicker from '../studio/CharacterPicker';
import { roadPost } from '../lib/graphic-posts';
import GraphicStudio, { LogoButtons, studioCall, useFacesVersion, type BuildArgs } from '../studio/GraphicStudio';
import { buildRoad, type RoadCard, type RoadLogoPlace, type RoadTone } from '../studio/road';

const inv = <T,>(ch: string, ...a: unknown[]) => (window as any).afgc.invoke(ch, ...a) as Promise<T>;

interface Row {
  label: string;
  line: string;
  sub: string;
  tone: RoadTone;
}
interface Contender {
  disc: string;
  name: string;
  prefix: string;
  country: string;
  character: string;
  points: number;
  rank: number;
  stat: string;
  attending: boolean;
  rows: Row[];
  line: string;
  sub: string;
}
interface Plan {
  circuitId: number;
  events: Array<{ eventId: number; name: string; tier: string; region: string; startAt: number; place: string }>;
  eventId: number | null;
  eventName: string;
  tier: string;
  place: string;
  startAt: number;
  attendance: 'registered' | 'region' | 'none';
  contenders: Contender[];
  notes: string[];
  entry?: { registered: number | null; final: boolean; setting?: 'final' | 'open' };
}
interface Saved {
  eventId: number | null;
  kicker: string;
  subtitle: string;
  footnote: string;
  big: Contender[];
  small: Contender[];
  /** Where the event's logo goes (older saves: in the title). */
  logoPlace?: RoadLogoPlace;
}

const series = (s: string) => s.replace(/\s+20\d\d$/, '').trim();
const day = (s: number) => (s ? new Date(s * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }).toUpperCase() : '');
const LOGO_PLACES = [
  { value: 'title', label: 'In the title ("Road to" + logo)' },
  { value: 'corner', label: 'Top right' },
  { value: 'off', label: "Don't show" },
];
const TONES = [
  { value: 'in', label: 'In (green)' },
  { value: 'maybe', label: 'Depends (yellow)' },
  { value: 'out', label: 'Out (red)' },
];

function fresh(plan: Plan, circuit: string): Saved {
  const there = plan.contenders.filter((c) => c.attending);
  const away = plan.contenders.filter((c) => !c.attending);
  return {
    eventId: plan.eventId,
    kicker: `${circuit} · the last ${plan.tier}`,
    subtitle: [day(plan.startAt), plan.place].filter(Boolean).join(' · '),
    footnote: `Points as of ${day(Date.now() / 1000)}`,
    big: there.slice(0, 2),
    small: away.slice(0, 2),
  };
}

export default function RoadPage() {
  const [circuits, setCircuits] = useState<Array<{ id: number; name: string; game: string }>>([]);
  const [circuitId, setCircuitId] = useState<string | null>(null);
  const [data, setData] = useState<StudioLeaderboard | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [state, setState] = useState<Saved | null>(null);
  const [working, setWorking] = useState(false);
  const [roster, setRoster] = useState<StudioRosterEntry[]>([]);
  const [assets, setAssets] = useState<Record<string, StudioArt>>({});
  const loaded = useRef('');
  const [evLogo, setEvLogo] = useState<{ url: string; light: boolean; aspect: number } | null>(null);
  const [logoTick, setLogoTick] = useState(0);

  useEffect(() => {
    studioCall<Array<{ id: number; name: string; game: string }>>('circuits')
      .then((list) => {
        setCircuits(list);
        if (list.length) setCircuitId((cur) => cur || String(list[0].id));
      })
      .catch(notifyError);
  }, []);

  const work = useCallback(
    async (eventId: number | null, keepPeople: boolean) => {
      if (!circuitId) return;
      setWorking(true);
      try {
        const p = await inv<Plan>('circuit:roadPlan', Number(circuitId), eventId);
        setPlan(p);
        setState((cur) => {
          const base = fresh(p, data?.circuit || '');
          if (!cur || !keepPeople) return base;
          // Same people, fresh conditions (your wording is replaced for them).
          const pick = (list: Contender[]) => list.map((c) => p.contenders.find((x) => x.disc === c.disc) || c);
          return { ...cur, eventId: p.eventId, big: pick(cur.big), small: pick(cur.small) };
        });
      } catch (e) {
        notifyError(e, 'Could not work it out');
      } finally {
        setWorking(false);
      }
    },
    [circuitId, data?.circuit]
  );

  // A tour: its graphic settings, your saved Road (or a fresh one worked out).
  useEffect(() => {
    if (!circuitId) return;
    let live = true;
    setData(null);
    setPlan(null);
    setState(null);
    loaded.current = '';
    (async () => {
      try {
        const d = await studioCall<StudioLeaderboard>('leaderboard', Number(circuitId));
        if (!live) return;
        setData(d);
        studioCall<StudioRosterEntry[]>('roster', d.gameId, d.game)
          .then((r) => live && setRoster(r))
          .catch(() => live && setRoster([]));
        const saved = await inv<Saved | null>('circuit:roadLoad', Number(circuitId));
        if (!live) return;
        if (saved) {
          setState(saved);
          loaded.current = circuitId;
          inv<Plan>('circuit:roadPlan', Number(circuitId), saved.eventId)
            .then((p) => live && setPlan(p))
            .catch(() => undefined);
        } else {
          setWorking(true);
          const p = await inv<Plan>('circuit:roadPlan', Number(circuitId), null);
          if (!live) return;
          setPlan(p);
          setState(fresh(p, d.circuit));
          loaded.current = circuitId;
          setWorking(false);
        }
      } catch (e) {
        if (live) notifyError(e);
      }
    })();
    return () => {
      live = false;
    };
  }, [circuitId]);

  // Saved as you go.
  useEffect(() => {
    if (!state || !circuitId || loaded.current !== circuitId) return;
    const t = setTimeout(() => void inv('circuit:roadSave', Number(circuitId), state).catch(() => undefined), 500);
    return () => clearTimeout(t);
  }, [state, circuitId]);

  // Art and flags for everyone on the graphic.
  const faces = useFacesVersion();
  const people = useMemo(() => [...(state?.big || []).map((c, i) => ({ key: `b${i}`, c })), ...(state?.small || []).map((c, i) => ({ key: `s${i}`, c }))], [state?.big, state?.small]);
  const want = people.map((p) => `${p.key}|${p.c.character}|${p.c.country}`).join('#');
  useEffect(() => {
    if (!data) return;
    let live = true;
    const reqs: StudioAssetRequest[] = [];
    for (const { key, c } of people) {
      if (c.character) reqs.push({ key, kind: 'character', game: data.game, character: c.character });
      if (c.country) reqs.push({ key: `f:${key}`, kind: 'flag', country: c.country });
    }
    studioCall<Record<string, StudioArt>>('assets', reqs)
      .then((a) => live && setAssets(a))
      .catch(() => live && setAssets({}));
    return () => {
      live = false;
    };
  }, [want, faces, data?.game]); // eslint-disable-line react-hooks/exhaustive-deps

  // The deciding event's logo (Assets\\tournament logos, by name).
  const evName = plan?.eventName || '';
  useEffect(() => {
    let live = true;
    setEvLogo(null);
    if (!evName) return;
    inv<{ url: string; light: boolean } | null>('circuit:roadLogo', evName)
      .then((l) => {
        if (!live || !l?.url) return;
        const img = new Image();
        img.onload = () => live && setEvLogo({ ...l, aspect: img.naturalWidth / Math.max(1, img.naturalHeight) });
        img.onerror = () => live && setEvLogo({ ...l, aspect: 2.5 });
        img.src = l.url;
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [evName, logoTick]);

  const title = `Road to ${series(plan?.eventName || '') || '…'}`;
  const build = useCallback(
    (a: BuildArgs) => {
      if (!data || !state) return [];
      const art: Record<string, StudioArt[]> = {};
      const flags: Record<string, string> = {};
      const card = (key: string, c: Contender): RoadCard => {
        if (assets[key]?.url) art[key] = [assets[key]];
        if (assets[`f:${key}`]?.url) flags[key] = assets[`f:${key}`].url;
        return { key, name: c.name, prefix: c.prefix, stat: c.stat, rows: c.rows, line: c.line, sub: c.sub };
      };
      const svg = buildRoad({
        theme: a.theme,
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
        kicker: state.kicker,
        title: a.title || title,
        subtitle: state.subtitle,
        footnote: state.footnote,
        hashtag: a.showHashtag ? data.hashtag : '',
        big: state.big.map((c, i) => card(`b${i}`, c)),
        small: state.small.map((c, i) => card(`s${i}`, c)),
        art,
        flags,
        logos: { tour: data.tourLogo, game: data.gameLogo, afgc: data.afgcLogo, light: data.logoLight },
        eventLogo: evLogo ? { ...evLogo, place: state.logoPlace || 'title', replaces: series(plan?.eventName || '') } : undefined,
      });
      return [{ name: title, svg }];
    },
    [data, state, assets, title, evLogo, plan?.eventName]
  );

  // Tell the app the deciding event's registration has closed (or go back to start.gg's word), then work it out again.
  const setList = async (list: 'final' | null) => {
    if (!plan?.eventId) return;
    try {
      await inv('circuit:setEventList', plan.eventId, list);
      await work(plan.eventId, true);
    } catch (e) {
      notifyError(e);
    }
  };
  const set = (p: Partial<Saved>) => setState((s) => (s ? { ...s, ...p } : s));
  const setCard = (which: 'big' | 'small', i: number, p: Partial<Contender>) =>
    setState((s) => (s ? { ...s, [which]: s[which].map((c, k) => (k === i ? { ...c, ...p } : c)) } : s));
  const onCard = (disc: string) => (state?.big.some((c) => c.disc === disc) ? 'big' : state?.small.some((c) => c.disc === disc) ? 'small' : null);
  const place = (c: Contender, which: 'big' | 'small' | null) =>
    setState((s) => {
      if (!s) return s;
      const big = s.big.filter((x) => x.disc !== c.disc);
      const small = s.small.filter((x) => x.disc !== c.disc);
      if (which === 'big') return { ...s, big: [...big, c].slice(-2), small };
      if (which === 'small') return { ...s, big, small: [...small, c].slice(-2) };
      return { ...s, big, small };
    });

  const cardEditor = (which: 'big' | 'small', c: Contender, i: number) => (
    <div key={`${which}${c.disc}`} style={{ border: '1px solid var(--afgc-line-soft, #2a3350)', borderRadius: 8, padding: 10 }}>
      <Group justify="space-between" mb={6}>
        <Text fw={700}>
          {which === 'big' ? `Main card ${i + 1}` : `Knock-on ${i + 1}`}: {[c.prefix, c.name].filter(Boolean).join(' ')}
        </Text>
        <Button size="compact-xs" variant="subtle" color="red" onClick={() => place(c, null)}>
          Take off
        </Button>
      </Group>
      <Group gap={8} align="flex-end" mb={6} wrap="nowrap">
        <TextInput size="xs" label="Line under the name" value={c.stat} onChange={(e) => setCard(which, i, { stat: e.currentTarget.value })} style={{ flex: 1 }} />
        <div style={{ width: 230 }}>
          <Text size="xs" fw={500} mb={2}>
            Character
          </Text>
          <CharacterPicker roster={roster} value={c.character ? [c.character] : []} onChange={(l) => setCard(which, i, { character: l[0] || '' })} max={1} gameName={data?.game} player={c.name} />
        </div>
      </Group>
      {which === 'small' ? (
        <>
          <TextInput size="xs" label="Line" value={c.line} onChange={(e) => setCard(which, i, { line: e.currentTarget.value })} mb={4} />
          <TextInput size="xs" label="Smaller line" value={c.sub} onChange={(e) => setCard(which, i, { sub: e.currentTarget.value })} />
        </>
      ) : (
        <Stack gap={4}>
          {c.rows.map((r, k) => (
            <Group key={k} gap={4} wrap="nowrap" align="flex-start">
              <TextInput size="xs" w={120} value={r.label} onChange={(e) => setCard(which, i, { rows: c.rows.map((x, j) => (j === k ? { ...x, label: e.currentTarget.value } : x)) })} />
              <Stack gap={2} style={{ flex: 1 }}>
                <TextInput size="xs" value={r.line} onChange={(e) => setCard(which, i, { rows: c.rows.map((x, j) => (j === k ? { ...x, line: e.currentTarget.value } : x)) })} />
                <TextInput size="xs" value={r.sub} placeholder="Smaller line" onChange={(e) => setCard(which, i, { rows: c.rows.map((x, j) => (j === k ? { ...x, sub: e.currentTarget.value } : x)) })} />
              </Stack>
              <Select size="xs" w={150} data={TONES} value={r.tone} onChange={(v) => setCard(which, i, { rows: c.rows.map((x, j) => (j === k ? { ...x, tone: (v as RoadTone) || 'in' } : x)) })} allowDeselect={false} />
              <ActionIcon size="sm" variant="subtle" disabled={k === 0} onClick={() => { const l = [...c.rows]; [l[k - 1], l[k]] = [l[k], l[k - 1]]; setCard(which, i, { rows: l }); }} aria-label="Up">
                <IconArrowUp size={13} />
              </ActionIcon>
              <ActionIcon size="sm" variant="subtle" disabled={k === c.rows.length - 1} onClick={() => { const l = [...c.rows]; [l[k + 1], l[k]] = [l[k], l[k + 1]]; setCard(which, i, { rows: l }); }} aria-label="Down">
                <IconArrowDown size={13} />
              </ActionIcon>
              <ActionIcon size="sm" variant="subtle" color="red" onClick={() => setCard(which, i, { rows: c.rows.filter((_, j) => j !== k) })} aria-label="Remove row">
                <IconTrash size={13} />
              </ActionIcon>
            </Group>
          ))}
          {c.rows.length < 4 && (
            <Button size="compact-xs" variant="subtle" leftSection={<IconPlus size={13} />} onClick={() => setCard(which, i, { rows: [...c.rows, { label: '', line: '', sub: '', tone: 'in' }] })} style={{ alignSelf: 'flex-start' }}>
              Add a row
            </Button>
          )}
        </Stack>
      )}
    </div>
  );

  return (
    <div>
      <Panel>
        <Group gap="md" align="flex-end" wrap="wrap">
          <Select label="Tour" data={circuits.map((c) => ({ value: String(c.id), label: c.name }))} value={circuitId} onChange={setCircuitId} w={340} allowDeselect={false} />
          <Select
            label="Deciding event"
            data={(plan?.events || []).map((e) => ({ value: String(e.eventId), label: `${series(e.name)} · ${e.tier} · ${day(e.startAt)}` }))}
            value={plan?.eventId ? String(plan.eventId) : null}
            onChange={(v) => v && void work(Number(v), false)}
            w={380}
            placeholder={plan && !plan.events.length ? 'No events left' : 'Pick the event'}
            allowDeselect={false}
          />
          <Tooltip label="Play out every top 3 at that event again (registrations and points as they are now). Your people stay; their condition lines are rewritten.">
            <Button leftSection={<IconRefresh size={15} />} loading={working} onClick={() => void work(plan?.eventId ?? null, true)} disabled={!circuitId}>
              Work it out
            </Button>
          </Tooltip>
        </Group>
      </Panel>

      {!data || !state ? (
        <Group justify="center" p="xl">
          <Loader />
        </Group>
      ) : (
        <div className="split" style={{ display: 'grid', gridTemplateColumns: 'minmax(380px, 1fr) minmax(520px, 1.25fr)', gap: 16, alignItems: 'start' }}>
          <Stack gap="md" className="split-col">
            {plan && (plan.notes.length > 0 || plan.entry) && (
              <div style={{ flexShrink: 0, border: '1px solid var(--mantine-color-yellow-8)', borderRadius: 8, padding: '8px 12px', background: 'rgba(250, 176, 5, 0.06)' }}>
                {plan.entry && plan.entry.registered != null && (
                  <Group gap={8} mb={plan.notes.length ? 6 : 0} wrap="wrap">
                    <Text size="xs" fw={600}>
                      {series(plan.eventName)} entrant list: {plan.entry.registered} in, {plan.entry.final ? 'final' : 'still open'}
                      {plan.entry.setting ? ' (set by you)' : ''}
                    </Text>
                    {!plan.entry.final && (
                      <Button size="compact-xs" variant="light" color="yellow" onClick={() => void setList('final')}>
                        Registration has closed
                      </Button>
                    )}
                    {plan.entry.setting && (
                      <Button size="compact-xs" variant="subtle" color="gray" onClick={() => void setList(null)}>
                        Back to what start.gg says
                      </Button>
                    )}
                  </Group>
                )}
                {plan.notes.map((n) => (
                  <Text key={n} size="xs" c="dimmed" style={{ lineHeight: 1.5 }}>
                    {n}
                  </Text>
                ))}
              </div>
            )}
            <Panel title={`Players whose spot depends on ${series(plan?.eventName || 'it')} (${plan?.contenders.length ?? 0})`}>
              <div style={{ maxHeight: 340, overflowY: 'auto', overflowX: 'hidden' }}>
                <Stack gap={8}>
                  {(plan?.contenders || []).map((c) => {
                    const where = onCard(c.disc);
                    return (
                      <div key={c.disc} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, alignItems: 'start' }}>
                        <div style={{ minWidth: 0 }}>
                          <Group gap={6} wrap="nowrap">
                            <Text size="sm" fw={600} truncate>
                              {[c.prefix, c.name].filter(Boolean).join(' ')}
                            </Text>
                            {c.attending ? <Badge size="xs" color="teal" style={{ flexShrink: 0 }}>at the event</Badge> : <Badge size="xs" variant="outline" color="gray" style={{ flexShrink: 0 }}>not there</Badge>}
                          </Group>
                          <Text size="xs" c="dimmed">
                            {c.stat}
                          </Text>
                          {c.rows.map((r, k) => (
                            <Text key={k} size="xs" style={{ lineHeight: 1.45 }}>
                              <span style={{ color: r.tone === 'in' ? 'var(--afgc-mint)' : r.tone === 'out' ? 'var(--mantine-color-red-4)' : 'var(--mantine-color-yellow-5)', fontWeight: 600 }}>{r.label}</span> {r.line}
                            </Text>
                          ))}
                        </div>
                        <Group gap={4} wrap="nowrap">
                          <Button size="compact-xs" variant={where === 'big' ? 'filled' : 'default'} onClick={() => place(c, where === 'big' ? null : 'big')}>
                            Main
                          </Button>
                          <Button size="compact-xs" variant={where === 'small' ? 'filled' : 'default'} onClick={() => place(c, where === 'small' ? null : 'small')}>
                            Knock-on
                          </Button>
                        </Group>
                      </div>
                    );
                  })}
                  {plan && !plan.contenders.length && (
                    <Text size="sm" c="dimmed">
                      Nobody's spot changes with this event's result.
                    </Text>
                  )}
                </Stack>
              </div>
            </Panel>
            {plan?.eventName && (
              <Panel title={`${series(plan.eventName)} logo`}>
                <Group gap={10} wrap="nowrap" align="center" mb={8}>
                  <div style={{ width: 120, height: 50, flexShrink: 0, borderRadius: 4, background: !evLogo || evLogo.light ? '#1d2233' : 'rgba(255,255,255,0.85)', display: 'grid', placeItems: 'center', overflow: 'hidden' }}>
                    {evLogo ? (
                      <img src={evLogo.url} alt="" style={{ maxWidth: 112, maxHeight: 44, objectFit: 'contain' }} />
                    ) : (
                      <Text size="10px" c="dimmed">
                        none yet
                      </Text>
                    )}
                  </div>
                  <Select size="xs" label="Where" data={LOGO_PLACES} value={state.logoPlace || 'title'} onChange={(v) => set({ logoPlace: (v as RoadLogoPlace) || 'title' })} allowDeselect={false} style={{ flex: 1 }} />
                </Group>
                <LogoButtons compact logo={{ tournament: plan.eventName, found: !!evLogo, onChange: () => setLogoTick((n) => n + 1) }} />
                <Text size="xs" c="dimmed" mt={6} style={{ lineHeight: 1.45 }}>
                  Saved in Assets\tournament logos as the series name, so Top 8 and Upcoming graphics for {series(plan.eventName)} use it too.
                </Text>
              </Panel>
            )}
            <Panel title="Words on the graphic">
              <Stack gap={6}>
                <TextInput size="xs" label="Small line above the title" value={state.kicker} onChange={(e) => set({ kicker: e.currentTarget.value })} />
                <TextInput size="xs" label="Line under the title" value={state.subtitle} onChange={(e) => set({ subtitle: e.currentTarget.value })} />
                <TextInput size="xs" label="Bottom note" value={state.footnote} onChange={(e) => set({ footnote: e.currentTarget.value })} />
                <Text size="xs" c="dimmed">
                  The title is in the graphic settings on the right (empty = "{title}").
                </Text>
              </Stack>
            </Panel>
            {state.big.map((c, i) => cardEditor('big', c, i))}
            {state.small.map((c, i) => cardEditor('small', c, i))}
          </Stack>
          <div className="split-col">
            <Panel title="Graphic: Road to…">
              <GraphicStudio
                kind="leaderboard"
                prefsKey={`road.${data.circuitId}`}
                prefs={data.prefs}
                suggestedTheme={data.suggestedTheme}
                tour={data.tour}
                texture={data.texture}
                fileTitle={title}
                artParts={[{ value: 'road', label: 'Player art' }]}
                place={plan?.eventName ? { event: plan.eventName, startAt: plan.startAt, fileName: title } : undefined}
                build={build}
                hashtagToggle
                post={(a) => roadPost({ title, subtitle: state.subtitle, circuit: data.circuit, big: state.big, small: state.small, footnote: state.footnote, hashtag: a.showHashtag ? data.hashtag : '' })}
                titlePlaceholder={title}
              />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
