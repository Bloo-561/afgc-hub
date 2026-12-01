// src/renderer/pages/PreviewPage.tsx
//
// Graphics → "Qualifier preview": before a tour event, the top entrants by world rating who haven't
// qualified yet, and the Finals spots (who has one, how many are open). Entrants are read from the
// event's start.gg page; for a placeholder event, paste its start.gg event link once it has one.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, Group, Loader, SegmentedControl, Select, Stack, Text, TextInput } from '@mantine/core';
import { IconAlertTriangle, IconRefresh } from '@tabler/icons-react';
import type { StudioArt, StudioAssetRequest, StudioLeaderRow, StudioPreview, StudioRosterEntry } from '../../shared/studio';
import { Panel } from '../components/ui';
import { notifyError } from '../lib/app-context';
import CharacterPicker from '../studio/CharacterPicker';
import GraphicStudio, { studioCall, useFacesVersion, type BuildArgs } from '../studio/GraphicStudio';
import { buildQualifierPreview, rowKey } from '../studio/leaderboard';

const LAST = 'afgc.preview.circuit';
const series = (s: string) => s.replace(/\s+20\d\d$/, '').trim();
const day = (ts: number) => (ts ? new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');

export default function PreviewPage() {
  const [circuits, setCircuits] = useState<Array<{ id: number; name: string; game: string }>>([]);
  const [circuitId, setCircuitId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST);
    } catch {
      return null;
    }
  });
  const [eventId, setEventId] = useState<number | null>(null);
  const [count, setCount] = useState('8');
  const [data, setData] = useState<StudioPreview | null>(null);
  const [rows, setRows] = useState<StudioLeaderRow[]>([]);
  const [link, setLink] = useState('');
  const [roster, setRoster] = useState<StudioRosterEntry[]>([]);
  const [assets, setAssets] = useState<Record<string, StudioArt>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    studioCall<Array<{ id: number; name: string; game: string }>>('circuits')
      .then((list) => {
        setCircuits(list);
        // Tours with qualifier spots first (that's what this graphic is about).
        setCircuitId((cur) => (cur && list.some((c) => String(c.id) === cur) ? cur : (list.find((c) => /bending/i.test(c.name)) || list[0])?.id?.toString() ?? null));
      })
      .catch(notifyError);
  }, []);

  const load = useCallback(
    async (ev: number | null, newLink?: string) => {
      if (!circuitId) return;
      setLoading(true);
      try {
        const d = await studioCall<StudioPreview>('preview', Number(circuitId), ev, newLink ?? null, Number(count));
        setData(d);
        setRows(d.contenders);
        setEventId(d.eventId);
        setLink(d.link);
        studioCall<StudioRosterEntry[]>('roster', d.board.gameId, d.board.game)
          .then(setRoster)
          .catch(() => setRoster([]));
      } catch (e) {
        notifyError(e);
      } finally {
        setLoading(false);
      }
    },
    [circuitId, count]
  );
  useEffect(() => {
    if (!circuitId) return;
    try {
      localStorage.setItem(LAST, circuitId);
    } catch {
      /* not remembered */
    }
    setData(null);
    void load(null);
  }, [circuitId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (data) void load(eventId);
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  const faces = useFacesVersion();
  const want = rows.map((r) => `${rowKey(r)}|${r.characters.join(',')}|${r.country}`).join('#');
  useEffect(() => {
    if (!data) return;
    let live = true;
    const reqs: StudioAssetRequest[] = [];
    for (const r of rows) {
      const key = rowKey(r);
      r.characters.forEach((c, k) => reqs.push({ key: `${key}.${k}`, kind: 'character', game: data.board.game, character: c }));
      if (r.country) reqs.push({ key: `f:${key}`, kind: 'flag', country: r.country });
    }
    studioCall<Record<string, StudioArt>>('assets', reqs)
      .then((a) => live && setAssets(a))
      .catch(() => live && setAssets({}));
    return () => {
      live = false;
    };
  }, [want, faces, data?.board.game]); // eslint-disable-line react-hooks/exhaustive-deps

  const setChars = (r: StudioLeaderRow, chars: string[]) => {
    setRows((list) => list.map((x) => (x.discriminator === r.discriminator ? { ...x, characters: chars, character: chars[0] || '' } : x)));
    if (r.discriminator && data?.board.gameId) void studioCall('saveTeam', r.discriminator, data.board.gameId, chars).catch(notifyError);
  };

  const title = data ? series(data.eventName) : '';
  const sub = data ? [day(data.startAt), data.place, data.entrants ? `${data.entrants} ENTRANTS SO FAR` : ''].filter(Boolean).join('  ·  ').toUpperCase() : '';
  const build = useCallback(
    (a: BuildArgs) => {
      if (!data) return [];
      const b = data.board;
      const art: Record<string, StudioArt[]> = {};
      const flags: Record<string, string> = {};
      const pointsLabel: Record<string, string> = {};
      for (const r of rows) {
        const key = rowKey(r);
        art[key] = r.characters.map((_, k) => assets[`${key}.${k}`]).filter((x): x is StudioArt => !!x?.url);
        if (assets[`f:${key}`]?.url) flags[key] = assets[`f:${key}`].url;
        pointsLabel[r.discriminator] = r.points ? `WORLD #${r.points}` : 'UNRANKED';
      }
      return buildQualifierPreview({
        theme: a.theme,
        layout: 'cards',
        circuit: b.circuit,
        game: b.game,
        updated: b.updated,
        cutoff: 0,
        finals: b.finals,
        rows,
        slots: b.slots,
        art,
        flags,
        title: a.title || title,
        note: a.note,
        hashtag: a.showHashtag ? b.hashtag : '',
        logos: { tour: b.tourLogo, game: b.gameLogo, afgc: b.afgcLogo, light: b.logoLight },
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
        pointsLabel,
        kicker: `${b.circuit.replace(/\s+20\d\d(\/20\d\d)?/, '')} · QUALIFIER PREVIEW`,
        sub,
        spotsLeft: data.spotsLeft,
        spotsTotal: data.spotsTotal,
        spotsHere: data.spotsHere,
        qualifiedHere: data.qualifiedHere,
      });
    },
    [data, rows, assets, title, sub]
  );

  const post = () => {
    if (!data) return '';
    const b = data.board;
    const taken = b.slots.filter((s) => s.filled && s.player);
    return [
      `${title}: ${b.circuit} qualifier preview`,
      [day(data.startAt), data.place ? data.place.toLowerCase().replace(/(^|[\s,])([a-z])/g, (_m, x: string, y: string) => x + y.toUpperCase()) : ''].filter(Boolean).join(' · '),
      data.spotsHere ? (data.spotsHere === 1 ? `The winner qualifies${b.finals ? ` for ${b.finals}` : ''}.` : `The top ${data.spotsHere} qualify.`) : '',
      `${data.spotsLeft} of ${data.spotsTotal} spots are still open.`,
      '',
      rows.length ? 'Top entrants not qualified yet (by world ranking):' : '',
      ...rows.map((r, i) => `${i + 1}. ${[r.sponsor, r.name].filter(Boolean).join(' ')}${r.points ? ` (world #${r.points})` : ''}`),
      '',
      taken.length ? `Already qualified: ${taken.map((s) => s.player!.name).join(', ')}` : '',
      data.qualifiedHere.length ? `Entered anyway: ${data.qualifiedHere.join(', ')}` : '',
      b.hashtag || '',
    ]
      .filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== ''))
      .join('\n')
      .trim();
  };

  const warnings = useMemo(() => {
    const out: string[] = [];
    if (data && !data.board.slots.length) out.push("This tour has no qualifier spots set up, so there's nothing to count on the right.");
    const noChar = rows.filter((r) => !r.characters.length).length;
    if (noChar) out.push(`${noChar} player${noChar === 1 ? ' has' : 's have'} no character yet: add them on the left.`);
    return out;
  }, [data, rows]);

  return (
    <div>
      <Panel>
        <Group gap="md" align="flex-end" wrap="wrap">
          <Select label="Tour" w={340} data={circuits.map((c) => ({ value: String(c.id), label: c.game ? `${c.name} · ${c.game}` : c.name }))} value={circuitId} onChange={setCircuitId} allowDeselect={false} />
          <Select
            label="Event"
            w={340}
            data={(data?.events || []).map((e) => ({ value: String(e.eventId), label: `${series(e.name)}${e.tier ? ` · ${e.tier}` : ''} · ${day(e.startAt)}` }))}
            value={eventId != null ? String(eventId) : null}
            onChange={(v) => v && void load(Number(v))}
            allowDeselect={false}
            placeholder="No events left"
          />
          <div>
            <Text size="sm" fw={500} mb={4}>
              Players shown
            </Text>
            <SegmentedControl value={count} onChange={setCount} data={['6', '8', '10']} />
          </div>
          {loading && <Loader size="sm" mb={8} />}
        </Group>
        <Group gap="sm" align="flex-end" mt="sm" wrap="nowrap">
          <TextInput style={{ flex: 1 }} label="The event's start.gg link (where the entrants are read from)" placeholder="https://www.start.gg/tournament/<name>/event/<event>" value={link} onChange={(e) => setLink(e.currentTarget.value)} />
          <Button variant="default" leftSection={<IconRefresh size={15} />} disabled={!data?.eventId || loading} onClick={() => void load(eventId, link)}>
            Read entrants
          </Button>
        </Group>
      </Panel>
      {data?.message && (
        <Alert mt="md" color="yellow" icon={<IconAlertTriangle size={16} />}>
          {data.message}
        </Alert>
      )}
      {data && data.eventId != null && (
        <div className="split" style={{ display: 'grid', gridTemplateColumns: 'minmax(360px, 1fr) minmax(520px, 1.3fr)', gap: 16, alignItems: 'start', marginTop: 16 }}>
          <Stack gap="md" className="split-col">
            <Panel title={`Top entrants not qualified yet (${rows.length} of ${data.entrants})`}>
              <Text size="xs" c="dimmed" mb={8}>
                Ordered by the app's world rating. Players who already have a spot are left out{data.qualifiedHere.length ? ` (entered anyway: ${data.qualifiedHere.join(', ')})` : ''}.
              </Text>
              {rows.map((r) => (
                <div key={r.discriminator} style={{ display: 'grid', gridTemplateColumns: '36px minmax(0, 1fr) minmax(0, 1.2fr)', gap: 8, alignItems: 'center', padding: '4px 0', borderBottom: '1px solid var(--afgc-line-soft, #2a3350)' }}>
                  <Text fw={700} ta="right">
                    {r.rank}
                  </Text>
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm" fw={600} truncate>
                      {[r.sponsor, r.name].filter(Boolean).join(' ')}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {r.points ? `World #${r.points}` : 'Unranked'} · {r.country || 'no country'}
                    </Text>
                  </div>
                  <CharacterPicker roster={roster} value={r.characters} onChange={(l) => setChars(r, l)} max={4} gameName={data.board.game} player={r.name} />
                </div>
              ))}
            </Panel>
            <Panel title={`Finals spots: ${data.spotsLeft} of ${data.spotsTotal} open`}>
              {data.board.slots.map((s) => (
                <Text key={s.slot} size="sm" c={s.filled ? undefined : 'dimmed'}>
                  {s.filled && s.player ? `${s.player.name} · ${series(s.event)}` : `Open · ${s.placeholder || series(s.event)}`}
                </Text>
              ))}
            </Panel>
          </Stack>
          <div className="split-col">
            <Panel title={`Graphic: ${title} preview`}>
              <GraphicStudio
                kind="leaderboard"
                prefsKey={`preview.${data.board.circuitId}`}
                prefs={data.board.prefs}
                suggestedTheme={data.board.suggestedTheme}
                tour={data.board.tour}
                texture={data.board.texture}
                fileTitle={`${title} Preview`}
                place={{ event: data.eventName, startAt: data.startAt, fileName: `${title} Qualifier Preview` }}
                artParts={[{ value: 'rows', label: 'Player art' }]}
                build={build}
                hashtagToggle
                noteField
                post={post}
                titlePlaceholder={title.toUpperCase()}
                warnings={warnings}
              />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
