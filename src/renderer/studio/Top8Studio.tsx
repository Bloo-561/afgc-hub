// src/renderer/studio/Top8Studio.tsx
//
// (Used by the old bracket screens, which the Graphics tab replaced.)
// The app-drawn Top 8 Matchups / Top 8 Results graphic for the Top 8 screens.
// Gets the event's details, logos, character art (framed on the face) and
// flags, then hands the drawing to GraphicStudio.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader, Group, Text } from '@mantine/core';
import type { StudioArt, StudioAssetRequest, StudioContext, StudioPlayer } from '../../shared/studio';
import { Panel } from '../components/ui';
import GraphicStudio, { studioCall, useFacesVersion, type BuildArgs } from './GraphicStudio';
import { buildMatchups } from './matchups';
import { buildResults } from './results';

export interface Top8StudioProps {
  kind: 'matchups' | 'results';
  eventId: number | null;
  tournament: string;
  gameName: string;
  players: StudioPlayer[];
  hashtags?: string[];
  notes?: Record<string, string>;
}

export default function Top8Studio(props: Top8StudioProps) {
  const { kind, eventId, tournament, gameName, players } = props;
  const [ctx, setCtx] = useState<StudioContext | null>(null);
  const [assets, setAssets] = useState<Record<string, StudioArt>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setLoading(true);
    studioCall<StudioContext>('context', eventId, tournament, gameName)
      .then((c) => live && setCtx(c))
      .catch((e) => live && setError((e as Error).message))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [eventId, tournament, gameName]);

  // Character art and flags, fetched again only when a player, character or country changes.
  const faces = useFacesVersion();
  const want = useMemo(
    () => players.map((p, i) => `${i}|${p.character || ''}|${p.country || ''}`).join('#'),
    [players]
  );
  useEffect(() => {
    let live = true;
    const reqs: StudioAssetRequest[] = [];
    players.forEach((p, i) => {
      if (p.character) reqs.push({ key: `c${i}`, kind: 'character', game: gameName, character: p.character });
      if (p.country) reqs.push({ key: `f${i}`, kind: 'flag', country: p.country });
    });
    studioCall<Record<string, StudioArt>>('assets', reqs)
      .then((r) => live && setAssets(r))
      .catch(() => live && setAssets({}));
    return () => {
      live = false;
    };
  }, [want, gameName, faces]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyed on content, so a parent re-render doesn't redraw the preview.
  const tagKey = (props.hashtags || []).filter(Boolean).join('|');
  const noteKey = JSON.stringify(props.notes || {});
  const hashtags = useMemo(() => (tagKey ? tagKey.split('|') : []), [tagKey]);
  const notes = useMemo(() => JSON.parse(noteKey) as Record<string, string>, [noteKey]);

  const build = useCallback(
    (a: BuildArgs) => {
      if (!ctx) return [];
      const art: Record<number, StudioArt[]> = {};
      const flags: Record<number, string> = {};
      players.forEach((_, i) => {
        if (assets[`c${i}`]?.url) art[i] = [assets[`c${i}`]];
        if (assets[`f${i}`]?.url) flags[i] = assets[`f${i}`].url;
      });
      const common = {
        theme: a.theme,
        tournament: ctx.tournament || tournament,
        game: ctx.game || gameName,
        gameShort: ctx.gameShort,
        date: ctx.date,
        entrants: ctx.entrants,
        title: a.title,
        hashtags,
        logos: { tournament: ctx.tournamentLogo, game: ctx.gameLogo, tour: ctx.tourLogo, afgc: ctx.afgcLogo, light: ctx.logoLight },
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
      };
      const name = `${ctx.tournament || tournament} ${ctx.gameShort || gameName}`.trim();
      if (kind === 'matchups') return [{ name, svg: buildMatchups({ ...common, players, art, flags }) }];
      return [{ name, svg: buildResults({ ...common, players, art, flags, notes, showPoints: a.showPoints }) }];
    },
    [ctx, assets, players, hashtags, notes, kind, tournament, gameName]
  );

  const warnings = useMemo(() => {
    const out: string[] = [];
    const noArt = players.filter((p, i) => p.character && !assets[`c${i}`]?.url).map((p) => p.character);
    if (noArt.length && Object.keys(assets).length) out.push(`No art found for ${[...new Set(noArt)].join(', ')} in your character images folder.`);
    const noChar = players.filter((p) => !p.character).length;
    if (noChar) out.push(`${noChar} player${noChar === 1 ? ' has' : 's have'} no character picked, so they show their initial.`);
    return out;
  }, [players, assets]);

  return (
    <Panel title={kind === 'matchups' ? 'Graphic: Top 8 Matchups' : 'Graphic: Top 8 Results'}>
      {loading && !ctx && (
        <Group gap={8}>
          <Loader size="xs" />
          <Text size="sm" c="dimmed">
            Getting the logos and character art…
          </Text>
        </Group>
      )}
      {error && (
        <Text size="sm" c="red">
          {error}
        </Text>
      )}
      {ctx && (
        <GraphicStudio
          kind={kind}
          prefsKey={`event.${eventId || ctx.tournament}`}
          prefs={ctx.prefs}
          suggestedTheme={ctx.suggestedTheme}
          texture={ctx.texture}
          fileTitle={`${ctx.tournament || tournament} ${ctx.gameShort || gameName}`.trim()}
          build={build}
          showPointsToggle={kind === 'results'}
          titlePlaceholder={kind === 'matchups' ? 'TOP 8 MATCHUPS' : 'TOP 8 RESULTS'}
          warnings={warnings}
        />
      )}
    </Panel>
  );
}
