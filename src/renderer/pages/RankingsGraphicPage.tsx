// src/renderer/pages/RankingsGraphicPage.tsx
//
// Graphics → "Rankings": a game's world (or one region's) top 10 / 20 from the app's ratings as a
// graphic: rank, character art, flag, sponsor and name, places moved since last month, rating.
// Characters come from what's saved for each player; change them here and they're saved too.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Group, Loader, ScrollArea, SegmentedControl, Select, Stack, Switch, Text } from '@mantine/core';
import type { StudioArt, StudioAssetRequest, StudioLeaderRow, StudioRankings, StudioRosterEntry } from '../../shared/studio';
import { api } from '../lib/api';
import { Panel } from '../components/ui';
import { notifyError } from '../lib/app-context';
import CharacterPicker from '../studio/CharacterPicker';
import GraphicStudio, { studioCall, useFacesVersion, type BuildArgs } from '../studio/GraphicStudio';
import { buildWorldRankings } from '../studio/leaderboard';
import { rankingsPost } from '../lib/graphic-posts';

const LAST = 'afgc.rankingsGraphic.game';
const rowKey = (r: StudioLeaderRow) => `r${r.rank}-${r.name}`;

export default function RankingsGraphicPage() {
  const [games, setGames] = useState<Array<{ gameId: number; name: string; abbr: string; activePlayers: number }>>([]);
  const [gameId, setGameId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST);
    } catch {
      return null;
    }
  });
  const [count, setCount] = useState('10');
  const [region, setRegion] = useState('');
  const [showRating, setShowRating] = useState(true);
  const [data, setData] = useState<StudioRankings | null>(null);
  const [rows, setRows] = useState<StudioLeaderRow[]>([]);
  const [roster, setRoster] = useState<StudioRosterEntry[]>([]);
  const [assets, setAssets] = useState<Record<string, StudioArt>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.rankings
      .games()
      .then((list) => {
        const sorted = [...list].sort((a, b) => b.activePlayers - a.activePlayers);
        setGames(sorted);
        setGameId((cur) => cur || (sorted[0] ? String(sorted[0].gameId) : null));
      })
      .catch(notifyError);
  }, []);

  useEffect(() => {
    if (!gameId) return;
    let live = true;
    setLoading(true);
    try {
      localStorage.setItem(LAST, gameId);
    } catch {
      /* not remembered */
    }
    studioCall<StudioRankings>('rankings', Number(gameId), Number(count), region)
      .then((d) => {
        if (!live) return;
        setData(d);
        setRows(d.rows);
        studioCall<StudioRosterEntry[]>('roster', d.gameId, d.game)
          .then((r) => live && setRoster(r))
          .catch(() => live && setRoster([]));
      })
      .catch((e) => live && notifyError(e))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [gameId, count, region]);

  const faces = useFacesVersion();
  const want = rows.map((r) => `${rowKey(r)}|${r.characters.join(',')}|${r.country}`).join('#');
  useEffect(() => {
    if (!data) return;
    let live = true;
    const reqs: StudioAssetRequest[] = [];
    for (const r of rows) {
      const key = rowKey(r);
      r.characters.forEach((c, k) => reqs.push({ key: `${key}.${k}`, kind: 'character', game: data.game, character: c }));
      if (r.country) reqs.push({ key: `f:${key}`, kind: 'flag', country: r.country });
    }
    studioCall<Record<string, StudioArt>>('assets', reqs)
      .then((a) => live && setAssets(a))
      .catch(() => live && setAssets({}));
    return () => {
      live = false;
    };
  }, [want, faces, data?.game]); // eslint-disable-line react-hooks/exhaustive-deps

  const setChars = (r: StudioLeaderRow, chars: string[]) => {
    setRows((list) => list.map((x) => (x.discriminator === r.discriminator ? { ...x, characters: chars, character: chars[0] || '' } : x)));
    if (r.discriminator && data) void studioCall('saveTeam', r.discriminator, data.gameId, chars).catch(notifyError);
  };

  const scope = region ? region.toUpperCase() : 'WORLD';
  const title = `${scope} RANKINGS`;
  const build = useCallback(
    (a: BuildArgs) => {
      if (!data) return [];
      const art: Record<string, StudioArt[]> = {};
      const flags: Record<string, string> = {};
      for (const r of rows) {
        const key = rowKey(r);
        art[key] = r.characters.map((_, k) => assets[`${key}.${k}`]).filter((x): x is StudioArt => !!x?.url);
        if (assets[`f:${key}`]?.url) flags[key] = assets[`f:${key}`].url;
      }
      return buildWorldRankings({
        theme: a.theme,
        layout: 'cards',
        circuit: title,
        game: data.game,
        updated: data.updated,
        cutoff: 0,
        finals: '',
        rows,
        slots: [],
        art,
        flags,
        title: a.title,
        hashtag: a.showHashtag ? '#AFGC' : '',
        logos: { tour: data.gameLogo, afgc: data.afgcLogo, light: { game: data.logoLight.game, tour: data.logoLight.game } },
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
        unit: '',
        hidePoints: !showRating,
        moves: region ? undefined : data.moves,
        sub: `TOP ${rows.length} · ${data.month} · ${data.ranked} RANKED PLAYERS${region ? '' : ' · ARROWS: PLACES MOVED SINCE LAST MONTH'}`,
      }).map((p) => ({ name: `${data.abbr || data.game} - ${title}`, svg: p.svg }));
    },
    [data, rows, assets, title, showRating, region]
  );

  const noChar = useMemo(() => rows.filter((r) => !r.characters.length).length, [rows]);

  return (
    <div>
      <Panel>
        <Group gap="md" align="flex-end" wrap="wrap">
          <Select label="Game" searchable data={games.map((g) => ({ value: String(g.gameId), label: `${g.name} (${g.activePlayers} active)` }))} value={gameId} onChange={setGameId} w={380} allowDeselect={false} />
          <div>
            <Text size="sm" fw={500} mb={4}>
              How many
            </Text>
            <SegmentedControl value={count} onChange={setCount} data={[{ value: '10', label: 'Top 10' }, { value: '20', label: 'Top 20' }]} />
          </div>
          <Select label="List" data={[{ value: '', label: 'World' }, ...(data?.regions || (region ? [region] : [])).map((r) => ({ value: r, label: r }))]} value={region} onChange={(v) => setRegion(v || '')} w={200} allowDeselect={false} />
          <Switch label="Show scores" checked={showRating} onChange={(e) => setShowRating(e.currentTarget.checked)} mb={6} />
        </Group>
      </Panel>
      {!data || loading ? (
        <Group justify="center" p="xl">
          <Loader />
        </Group>
      ) : (
        <div className="split" style={{ display: 'grid', gridTemplateColumns: 'minmax(360px, 1fr) minmax(520px, 1.3fr)', gap: 16, alignItems: 'start' }}>
          <Stack gap="md" className="split-col">
            <Panel title={`${region || 'World'} top ${rows.length}: ${data.game}`}>
              <Text size="xs" c="dimmed" mb={8}>
                From the World rankings page (same list, same filters as its defaults). Characters are the ones saved for each player; change them here and they're saved for every graphic.
              </Text>
              <ScrollArea.Autosize mah={720} type="auto" offsetScrollbars>
                {rows.map((r) => {
                  const mv = region ? undefined : data.moves[r.discriminator];
                  return (
                    <div key={r.discriminator} style={{ display: 'grid', gridTemplateColumns: '44px minmax(0, 1fr) minmax(0, 1.2fr)', gap: 8, alignItems: 'center', padding: '4px 0', borderBottom: '1px solid var(--afgc-line-soft, #2a3350)' }}>
                      <Text fw={700} ta="right">
                        {r.rank}
                      </Text>
                      <div style={{ minWidth: 0 }}>
                        <Text size="sm" fw={600} truncate>
                          {[r.sponsor, r.name].filter(Boolean).join(' ')}
                        </Text>
                        <Text size="xs" c="dimmed">
                          {r.points} · {r.country || 'no country'}
                          {mv === 'new' ? ' · new' : typeof mv === 'number' ? ` · ${mv > 0 ? `up ${mv}` : `down ${-mv}`}` : ''}
                        </Text>
                      </div>
                      <CharacterPicker roster={roster} value={r.characters} onChange={(l) => setChars(r, l)} max={4} gameName={data.game} player={r.name} />
                    </div>
                  );
                })}
                {!rows.length && (
                  <Text size="sm" c="dimmed">
                    Nobody is ranked for this game yet (World rankings → Update rankings).
                  </Text>
                )}
              </ScrollArea.Autosize>
            </Panel>
          </Stack>
          <div className="split-col">
            <Panel title={`Graphic: ${title}`}>
              <GraphicStudio
                kind="leaderboard"
                prefsKey={`rankings.${data.gameId}`}
                prefs={data.prefs}
                suggestedTheme={data.suggestedTheme}
                tour=""
                texture={data.texture}
                fileTitle={`${data.abbr || data.game} ${title}`}
                place={{ event: '', rankings: data.abbr || data.game }}
                artParts={[{ value: 'rows', label: 'Player art' }]}
                build={build}
                hashtagToggle
                post={(a) => rankingsPost(data, rows, region, a.showHashtag)}
                titlePlaceholder={title}
                warnings={noChar ? [`${noChar} player${noChar === 1 ? ' has' : 's have'} no character yet: add them on the left.`] : undefined}
              />
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
