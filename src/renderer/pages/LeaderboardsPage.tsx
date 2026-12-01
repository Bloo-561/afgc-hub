// src/renderer/pages/LeaderboardsPage.tsx
//
// Leaderboard graphics drawn by the app: pick a circuit, fix characters,
// pick a theme and layout, save.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Group, Loader, ScrollArea, Select, Stack, Text } from '@mantine/core';
import type { StudioArt, StudioAssetRequest, StudioLeaderboard, StudioLeaderRow, StudioRosterEntry } from '../../shared/studio';
import { PageHeader, Panel } from '../components/ui';
import { notifyError } from '../lib/app-context';
import CharacterPicker from '../studio/CharacterPicker';
import GraphicStudio, { LogoButtons, studioCall, useFacesVersion, type BuildArgs } from '../studio/GraphicStudio';
import { cropSizes } from '../studio/kit';
import { type LeaderboardInput, buildLeaderboard, rowKey, slotKey } from '../studio/leaderboard';
import { leaderboardPost } from '../lib/graphic-posts';

export default function LeaderboardsPage({ embedded = false }: { embedded?: boolean }) {
  const [circuits, setCircuits] = useState<Array<{ id: number; name: string; game: string }>>([]);
  const [circuitId, setCircuitId] = useState<string | null>(null);
  const [data, setData] = useState<StudioLeaderboard | null>(null);
  const [assets, setAssets] = useState<Record<string, StudioArt>>({});
  const [roster, setRoster] = useState<StudioRosterEntry[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    studioCall<Array<{ id: number; name: string; game: string }>>('circuits')
      .then((list) => {
        setCircuits(list);
        if (list.length) setCircuitId((cur) => cur || String(list[0].id));
      })
      .catch(notifyError);
  }, []);

  // After a logo is added or replaced: fetch the event logos again without losing your edits.
  const refreshLogos = () => {
    if (!circuitId) return;
    studioCall<StudioLeaderboard>('leaderboard', Number(circuitId))
      .then((d) =>
        setData((cur) =>
          cur
            ? {
                ...cur,
                slots: cur.slots.map((s) => {
                  const f = d.slots.find((x) => x.event === s.event);
                  return f ? { ...s, eventLogo: f.eventLogo, eventLogoLight: f.eventLogoLight } : s;
                }),
              }
            : cur
        )
      )
      .catch(notifyError);
  };

  useEffect(() => {
    if (!circuitId) return;
    let live = true;
    setLoading(true);
    setData(null);
    setAssets({});
    studioCall<StudioLeaderboard>('leaderboard', Number(circuitId))
      .then((d) => {
        if (!live) return;
        setData(d);
        studioCall<StudioRosterEntry[]>('roster', d.gameId, d.game)
          .then((r) => live && setRoster(r))
          .catch(() => live && setRoster([]));
      })
      .catch((e) => live && notifyError(e))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [circuitId]);

  // Everyone shown: standings rows and filled qualifier spots, by their key.
  const people = useMemo(() => {
    const out: Array<{ key: string; r: StudioLeaderRow }> = [];
    if (!data) return out;
    data.rows.forEach((r) => out.push({ key: rowKey(r), r }));
    data.slots.forEach((s) => s.player && out.push({ key: slotKey(s), r: s.player }));
    return out;
  }, [data]);

  // Art and flags, fetched again when characters change.
  const faces = useFacesVersion();
  const want = useMemo(() => people.map((x) => `${x.key}|${x.r.characters.join(',')}|${x.r.country}`).join('#'), [people]);
  useEffect(() => {
    if (!data) return;
    let live = true;
    const reqs: StudioAssetRequest[] = [];
    for (const { key, r } of people) {
      // Your crops for the leaderboard's boxes ("framed 240x60" folders), for this player's team size.
      const crops = cropSizes('leaderboard', r.characters.length);
      r.characters.forEach((c, k) => reqs.push({ key: `${key}.${k}`, kind: 'character', game: data.game, character: c, small: true, crops }));
      if (r.country) reqs.push({ key: `f:${key}`, kind: 'flag', country: r.country });
    }
    // Every character of the game once, for the usage chart's unused ones.
    for (const x of roster) if (x.hasArt && !/\(\d+\)$/.test(x.name)) reqs.push({ key: `c:${x.name}`, kind: 'character', game: data.game, character: x.name, small: true });
    studioCall<Record<string, StudioArt>>('assets', reqs)
      .then((a) => live && setAssets(a))
      .catch(() => live && setAssets({}));
    return () => {
      live = false;
    };
  }, [want, faces, roster]); // eslint-disable-line react-hooks/exhaustive-deps

  const setChars = (who: StudioLeaderRow, chars: string[]) => {
    if (!data) return;
    const fix = (r: StudioLeaderRow) => (r.discriminator && r.discriminator === who.discriminator) || r === who ? { ...r, characters: chars, character: chars[0] || '' } : r;
    setData({ ...data, rows: data.rows.map(fix), slots: data.slots.map((s) => (s.player ? { ...s, player: fix(s.player) } : s)) });
    if (who.discriminator && data.gameId) void studioCall('saveTeam', who.discriminator, data.gameId, chars).catch(notifyError);
  };

  const build = useCallback(
    (a: BuildArgs) => {
      if (!data) return [];
      const art: Record<string, StudioArt[]> = {};
      const flags: Record<string, string> = {};
      // One picture per character (for the usage chart), from whoever plays them, else the roster's own.
      const charArt: Record<string, StudioArt> = {};
      for (const x of roster) if (assets[`c:${x.name}`]?.url) charArt[x.name] = assets[`c:${x.name}`];
      for (const { key, r } of people) {
        r.characters.forEach((c, k) => {
          const a0 = assets[`${key}.${k}`];
          if (a0?.url && !charArt[c]) charArt[c] = a0;
        });
        art[key] = r.characters.map((_, k) => assets[`${key}.${k}`]).filter((x): x is StudioArt => !!x?.url);
        if (assets[`f:${key}`]?.url) flags[key] = assets[`f:${key}`].url;
      }
      return buildLeaderboard({
        theme: a.theme,
        layout: a.layout,
        circuit: data.circuit,
        game: data.game,
        updated: data.updated,
        cutoff: data.cutoff,
        finals: data.finals,
        rows: data.rows,
        slots: data.slots,
        art,
        flags,
        title: a.title,
        note: a.note,
        pulse: data.pulse,
        hashtag: a.showHashtag ? data.hashtag : '',
        showPoints: a.showPoints,
        mainsOnly: a.mainsOnly,
        allCharacters: a.showZeros ? [...new Set(roster.map((x) => x.name.replace(/\s*\(\d+\)$/, '')))] : undefined,
        charArt,
        logos: { tour: data.tourLogo, game: data.gameLogo, afgc: data.afgcLogo, light: data.logoLight },
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
      });
    },
    [data, assets, people, roster]
  );

  const warnings = useMemo(() => {
    if (!data) return [];
    const out: string[] = [];
    if (!data.rows.length && !data.slots.length) out.push('No points or qualifier spots on this circuit yet.');
    const noChar = people.filter((x) => !x.r.characters.length).length;
    if (noChar) out.push(`${noChar} player${noChar === 1 ? ' has' : 's have'} no character for ${data.game || 'this game'} yet — add them on the left.`);
    return out;
  }, [data, people]);

  const reloadRoster = () => {
    if (!data) return;
    studioCall<StudioRosterEntry[]>('roster', data.gameId, data.game)
      .then(setRoster)
      .catch(() => undefined);
  };
  const personRow = (r: StudioLeaderRow, label: string, sub: string) => (
    <Group key={`${label}-${r.discriminator}-${r.name}`} gap={8} wrap="nowrap" py={5} style={{ borderTop: '1px solid var(--afgc-line-soft)' }}>
      <Badge variant={r.status ? 'light' : 'outline'} color={r.status === 'auto' ? 'yellow' : r.status === 'in' ? 'green' : 'gray'} w={64} style={{ flexShrink: 0 }}>
        {label}
      </Badge>
      <div style={{ width: 150, flexShrink: 0, minWidth: 0 }}>
        <Text size="sm" fw={600} truncate>
          {r.sponsor ? (
            <Text span c="dimmed" size="sm">
              {r.sponsor}{' '}
            </Text>
          ) : null}
          {r.name}
        </Text>
        <Text size="xs" c="dimmed" truncate>
          {sub}
        </Text>
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <CharacterPicker roster={roster} value={r.characters} onChange={(c) => setChars(r, c)} disabled={!r.discriminator} gameName={data?.game} player={r.name} onRosterChanged={reloadRoster} />
      </div>
    </Group>
  );

  return (
    <div>
      {!embedded && (
        <PageHeader
          title="Leaderboards"
          subtitle="Leaderboard graphics drawn by the app from your circuit standings, in AFGC or tour themes and layouts. Add characters on the left; they're saved to the players."
        />
      )}
      <Panel>
        <Group align="flex-end" gap="sm">
          <Select
            label="Circuit"
            w={380}
            searchable
            value={circuitId}
            onChange={setCircuitId}
            data={circuits.map((c) => ({ value: String(c.id), label: c.game ? `${c.name} · ${c.game}` : c.name }))}
            nothingFoundMessage="No circuits"
          />
          {loading && (
            <Group gap={6} mb={8}>
              <Loader size="xs" />
              <Text size="sm" c="dimmed">
                Reading the standings…
              </Text>
            </Group>
          )}
        </Group>
      </Panel>
      {data && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(440px, 0.85fr) minmax(460px, 1.15fr)', gap: 16, marginTop: 16, alignItems: 'start' }}>
          <Stack gap={12} className="split-col">
            {data.slots.length > 0 && (
              <Panel title={`Qualifier spots (${data.slots.filter((s) => s.filled).length} of ${data.slots.length} filled)`}>
                {data.slots.map((s) =>
                  s.player ? (
                    personRow(s.player, s.placement ? s.placement.toUpperCase() : 'QUAL.', s.event)
                  ) : (
                    <Group key={`slot-${s.slot}`} gap={8} py={5} style={{ borderTop: '1px solid var(--afgc-line-soft)' }}>
                      <Badge variant="outline" color="gray" w={64}>
                        OPEN
                      </Badge>
                      <Text size="sm" c="dimmed">
                        {s.placeholder || s.event}
                      </Text>
                    </Group>
                  )
                )}
              </Panel>
            )}
            {data.slots.some((s) => s.event) && (
              <Panel title="Event logos">
                <Text size="xs" c="dimmed" mb={6} style={{ lineHeight: 1.45 }}>
                  The logo beside each qualifier. They live in Assets\tournament logos and are found by name, so a logo you add here is used for every year of that series (on Top 8 and Upcoming graphics too). Use Link to save one from a web address. A replaced one moves to tournament logos\_replaced.
                </Text>
                {[...new Map(data.slots.filter((s) => s.event).map((s) => [s.event, s])).values()].map((s) => (
                  <Group key={`logo-${s.event}`} gap={10} py={5} wrap="nowrap" justify="space-between" style={{ borderTop: '1px solid var(--afgc-line-soft)' }}>
                    <Group gap={10} wrap="nowrap" style={{ minWidth: 0 }}>
                      <div
                        style={{
                          width: 72,
                          height: 30,
                          flexShrink: 0,
                          borderRadius: 4,
                          background: s.eventLogoLight ? '#1d2233' : 'rgba(255,255,255,0.85)',
                          display: 'grid',
                          placeItems: 'center',
                          overflow: 'hidden',
                        }}
                      >
                        {s.eventLogo ? (
                          <img src={s.eventLogo} alt="" style={{ maxWidth: 66, maxHeight: 26, objectFit: 'contain' }} />
                        ) : (
                          <Text size="10px" c="dimmed">
                            none
                          </Text>
                        )}
                      </div>
                      <Text size="sm" className="truncate">
                        {s.event}
                      </Text>
                    </Group>
                    <LogoButtons compact logo={{ tournament: s.event, found: !!s.eventLogo, onChange: refreshLogos }} />
                  </Group>
                ))}
              </Panel>
            )}
            {data.rows.length > 0 && (
              <Panel title={`Standings (${data.rows.length})`}>
                <ScrollArea.Autosize mah={760} type="auto" offsetScrollbars>
                  {data.rows.map((r) => personRow(r, r.rankText, `${r.points.toLocaleString('en-US')} pts${r.note ? ` · ${r.note}` : r.status === 'auto' ? ' · qualified' : r.status === 'in' ? ' · inside the cutoff' : ''}`))}
                </ScrollArea.Autosize>
              </Panel>
            )}
          </Stack>
          <div className="split-col">
            <Panel title={`Graphic: ${data.circuit}`}>
              <GraphicStudio
                kind="leaderboard"
                prefsKey={`circuit.${data.circuitId}`}
                prefs={data.prefs}
                suggestedTheme={data.suggestedTheme}
                tour={data.tour}
                texture={data.texture}
                fileTitle={data.circuit}
                build={build}
                layouts
                hashtagToggle
                noteField
                post={(a) => leaderboardPost(data, a.layout, { note: a.note, showHashtag: a.showHashtag, inp: { rows: data.rows, slots: data.slots, cutoff: data.cutoff, showPoints: a.showPoints, mainsOnly: a.mainsOnly, pulse: data.pulse } as LeaderboardInput })}
                showPointsToggle={(l) => l === 'finalists'}
                titlePlaceholder={(l) => (l === 'race' ? 'THE RACE' : l === 'usage' ? 'CHARACTER USAGE' : l === 'finalists' ? 'FINALISTS' : l === 'rankings' ? 'RANKINGS' : l === 'slots' ? 'QUALIFIERS' : data.circuit.toUpperCase())}
                warnings={warnings}
              />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
