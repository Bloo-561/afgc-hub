// src/renderer/studio/CropGraphics.tsx
//
// Graphics > Crops > In graphics: the real Top 8 Matchups, Top 8 Results and Leaderboard graphics,
// filled with a game's characters a page at a time (players are named after their character), so
// you see each crop exactly as it lands. Click a character below to open its Affinity template.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Badge, Button, Group, Loader, SegmentedControl, Select, Text, Tooltip } from '@mantine/core';
import { IconChevronLeft, IconChevronRight, IconExternalLink } from '@tabler/icons-react';
import type { StudioArt, StudioAssetRequest, StudioContext, StudioKind, StudioLeaderRow, StudioPlayer, StudioSlot } from '../../shared/studio';
import { Panel } from '../components/ui';
import { notifyError } from '../lib/app-context';
import GraphicStudio, { studioCall, useFacesVersion, type BuildArgs } from './GraphicStudio';
import { cropSizes } from './kit';
import { buildMatchups } from './matchups';
import { buildResults } from './results';
import { buildLeaderboard, rowKey, slotKey } from './leaderboard';

interface CropChar {
  name: string;
  template: string;
  hasTemplate: boolean;
}

/** Art already fetched for the sample graphics, by game, graphic, team size and character. */
const artMem = new Map<string, StudioArt>();
/** Drop it (a face changed in Face mode). */
export function forgetCropArt() {
  artMem.clear();
}

const PLACES = ['1st', '2nd', '3rd', '4th', '5th', '5th', '7th', '7th'];
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'TH' : ['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH'}`;

export default function CropGraphics({ folder, label }: { folder: string; label: string }) {
  const [kind, setKind] = useState<StudioKind>('matchups');
  const [team, setTeam] = useState(1);
  const [page, setPage] = useState(0);
  const [gameName, setGameName] = useState('');
  const [chars, setChars] = useState<CropChar[] | null>(null);
  const [ctx, setCtx] = useState<StudioContext | null>(null);
  const [assets, setAssets] = useState<Record<string, StudioArt>>({});
  const [loadingArt, setLoadingArt] = useState(false);

  useEffect(() => {
    let live = true;
    setChars(null);
    setPage(0);
    studioCall<{ gameName: string; characters: CropChar[] }>('cropCharacters', folder)
      .then((r) => {
        if (!live) return;
        setGameName(r.gameName);
        setChars(r.characters);
      })
      .catch((e) => {
        if (live) setChars([]);
        notifyError(e);
      });
    return () => {
      live = false;
    };
  }, [folder]);

  useEffect(() => {
    if (!gameName) return;
    let live = true;
    studioCall<StudioContext>('context', null, 'Crop check', gameName)
      .then((c) => live && setCtx(c))
      .catch((e) => notifyError(e));
    return () => {
      live = false;
    };
  }, [gameName]);

  // Players per page: 8 for Top 8, 20 for the leaderboard cards; each gets `team` characters in a row.
  const perPage = (kind === 'leaderboard' ? 20 : 8) * team;
  const list = chars || [];
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  const safePage = Math.min(page, pages - 1);
  const onPage = useMemo(() => {
    const slice = list.slice(safePage * perPage, (safePage + 1) * perPage);
    // Fill the last page from the start so every box shows art.
    for (let i = 0; slice.length < perPage && list.length; i++) slice.push(list[i % list.length]);
    return slice;
  }, [list, safePage, perPage]);
  const groups = useMemo(() => {
    const out: CropChar[][] = [];
    for (let i = 0; i < onPage.length; i += team) out.push(onPage.slice(i, i + team));
    return out;
  }, [onPage, team]);

  // Art for this page's characters, with the crop sizes this graphic draws at this team size.
  const faces = useFacesVersion();
  const want = `${kind}|${team}|${onPage.map((c) => c.name).join(',')}`;
  useEffect(() => {
    if (!gameName || !onPage.length) return;
    let live = true;
    const crops = cropSizes(kind, team);
    const names = [...new Set(onPage.map((c) => c.name))];
    const memKey = (name: string) => `${gameName}|${kind}|${team}|${name}`;
    const have = () => Object.fromEntries(names.filter((n) => artMem.has(memKey(n))).map((n) => [n, artMem.get(memKey(n))!]));
    const missing = names.filter((n) => !artMem.has(memKey(n)));
    setAssets(have());
    if (!missing.length) {
      setLoadingArt(false);
      return;
    }
    const reqs: StudioAssetRequest[] = missing.map((name) => ({ key: name, kind: 'character', game: gameName, character: name, crops, small: kind === 'leaderboard' }));
    setLoadingArt(true);
    studioCall<Record<string, StudioArt>>('assets', reqs)
      .then((r) => {
        for (const [n, a] of Object.entries(r)) artMem.set(memKey(n), a);
        if (artMem.size > 400) [...artMem.keys()].slice(0, 100).forEach((k) => artMem.delete(k));
        if (live) setAssets(have());
      })
      .catch(() => undefined)
      .finally(() => live && setLoadingArt(false));
    return () => {
      live = false;
    };
  }, [want, gameName, faces]); // eslint-disable-line react-hooks/exhaustive-deps

  const build = useCallback(
    (a: BuildArgs) => {
      if (!ctx || !groups.length) return [];
      const artFor = (g: CropChar[]) => g.map((c) => assets[c.name]).filter((x): x is StudioArt => !!x?.url);
      const players: StudioPlayer[] = groups.map((g, i) => ({
        name: g.map((c) => c.name.replace(/\s*\(\d\)$/, '')).join(' / ').toUpperCase(),
        character: g[0]?.name,
        characters: g.map((c) => c.name),
        placement: PLACES[i] || '',
        points: Math.max(0, 1000 - i * 37),
      }));
      const common = {
        theme: a.theme,
        tournament: ctx.tournament || 'Crop check',
        game: gameName,
        gameShort: ctx.gameShort || label,
        date: ctx.date,
        entrants: 128,
        title: a.title,
        hashtags: [],
        logos: { tournament: ctx.tournamentLogo, game: ctx.gameLogo, tour: ctx.tourLogo, afgc: ctx.afgcLogo, light: ctx.logoLight },
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
      };
      const name = `Crop check ${label} ${safePage + 1}`;
      if (kind === 'matchups' || kind === 'results') {
        const art: Record<number, StudioArt[]> = {};
        groups.slice(0, 8).forEach((g, i) => (art[i] = artFor(g)));
        const p8 = players.slice(0, 8);
        if (kind === 'matchups') return [{ name, svg: buildMatchups({ ...common, players: p8, art, flags: {} }) }];
        return [{ name, svg: buildResults({ ...common, players: p8, art, flags: {}, notes: {}, showPoints: a.showPoints }) }];
      }
      const rows: StudioLeaderRow[] = groups.map((g, i) => ({
        discriminator: '',
        rank: i + 1,
        rankText: ordinal(i + 1),
        tied: false,
        name: players[i].name,
        sponsor: '',
        country: '',
        region: '',
        points: players[i].points || 0,
        character: g[0]?.name || '',
        characters: g.map((c) => c.name),
        status: i < 8 ? 'in' : '',
        note: '',
        events: 1,
        movement: '',
      }));
      // Qualifier spots (diamonds, qualified cards) filled by the first players of the page.
      const slots: StudioSlot[] = rows.slice(0, Math.min(12, rows.length)).map((r, i) => ({
        slot: i + 1,
        filled: true,
        player: r,
        event: `EVENT ${i + 1}`,
        eventLogo: '',
        eventLogoLight: false,
        tier: '',
        placement: '1st',
        placeholder: '',
      }));
      const art: Record<string, StudioArt[]> = {};
      rows.forEach((r, i) => (art[rowKey(r)] = artFor(groups[i])));
      slots.forEach((s, i) => (art[slotKey(s)] = artFor(groups[i])));
      return buildLeaderboard({
        theme: a.theme,
        layout: a.layout,
        circuit: `Crop check ${label}`,
        game: gameName,
        updated: '',
        cutoff: 8,
        finals: 'FINALS',
        rows,
        slots: a.layout === 'rankings' ? [] : slots,
        art,
        flags: {},
        title: a.title,
        hashtag: '',
        logos: { tour: ctx.tourLogo, game: ctx.gameLogo, afgc: ctx.afgcLogo, light: { tour: ctx.logoLight.tour, game: ctx.logoLight.game } },
        backdrop: a.backdrop,
        fontsCss: a.fontsCss,
      });
    },
    [ctx, groups, assets, kind, gameName, label, safePage]
  );

  if (chars === null) return <Loader size="sm" />;
  if (!gameName || !chars.length)
    return (
      <Text c="dimmed" size="sm">
        The graphics can't draw {label} yet: the app only finds art named like full_&lt;Name&gt;_0.png or file_&lt;Name&gt;_0.png (or Tokon's Standing art), and none was found for this game.
      </Text>
    );

  const first = safePage * perPage + 1;
  const last = Math.min(list.length, (safePage + 1) * perPage);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 360px) 1fr', gap: 16, alignItems: 'start' }}>
      <Panel title="What to show">
        <Text size="xs" fw={600} mb={4}>
          Graphic
        </Text>
        <SegmentedControl
          fullWidth
          size="xs"
          value={kind}
          onChange={(v) => {
            setKind(v as StudioKind);
            setPage(0);
          }}
          data={[
            { value: 'matchups', label: 'Matchups' },
            { value: 'results', label: 'Results' },
            { value: 'leaderboard', label: 'Leaderboard' },
          ]}
        />
        <Text size="xs" fw={600} mt="sm" mb={4}>
          Characters per player
        </Text>
        <SegmentedControl
          fullWidth
          size="xs"
          value={String(team)}
          onChange={(v) => {
            setTeam(Number(v));
            setPage(0);
          }}
          data={['1', '2', '3', '4'].map((v) => ({ value: v, label: v === '1' ? 'Solo' : `${v} (team)` }))}
        />
        <Group justify="space-between" mt="sm">
          <Button size="xs" variant="default" leftSection={<IconChevronLeft size={14} />} disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
            Back
          </Button>
          <Text size="sm">
            {first}–{last} of {list.length}
          </Text>
          <Button size="xs" variant="default" rightSection={<IconChevronRight size={14} />} disabled={safePage >= pages - 1} onClick={() => setPage(safePage + 1)}>
            Next
          </Button>
        </Group>
        <Select
          mt="xs"
          size="xs"
          label="Page"
          value={String(safePage)}
          onChange={(v) => setPage(Number(v || 0))}
          data={Array.from({ length: pages }, (_, i) => ({ value: String(i), label: `Page ${i + 1}: ${list.slice(i * perPage, (i + 1) * perPage).map((c) => c.name).slice(0, 3).join(', ')}…` }))}
          allowDeselect={false}
        />
        <Text size="xs" fw={600} mt="md" mb={4}>
          On this page: click to fix in Affinity {loadingArt && <Loader size={10} ml={4} />}
        </Text>
        <Group gap={4}>
          {[...new Map(onPage.map((c) => [c.name, c])).values()].map((c) => (
            <Tooltip key={c.name} label={c.hasTemplate ? 'Open the Affinity template' : 'No template found on the Desktop'} withArrow>
              <Badge
                variant="light"
                rightSection={c.hasTemplate ? <IconExternalLink size={10} /> : undefined}
                style={{ cursor: c.hasTemplate ? 'pointer' : 'default', textTransform: 'none' }}
                onClick={() => c.hasTemplate && void studioCall('cropOpen', c.template).catch(notifyError)}
              >
                {c.name}
              </Badge>
            </Tooltip>
          ))}
        </Group>
        <Text size="xs" c="dimmed" mt="md">
          After fixing: save, run AFGC - Export crops (open template) in Affinity, then press Pull in new exports above. Switch themes in the
          preview to check every look (each theme draws different box sizes).
        </Text>
      </Panel>
      <Panel title={`${label} · ${kind === 'matchups' ? 'Top 8 Matchups' : kind === 'results' ? 'Top 8 Results' : 'Leaderboard'}`}>
        {!ctx ? (
          <Loader size="sm" />
        ) : (
          <GraphicStudio
            key={kind}
            kind={kind}
            prefsKey={`crops.${kind}`}
            prefs={ctx.prefs}
            suggestedTheme={ctx.suggestedTheme}
            tour={ctx.tour}
            texture={ctx.texture}
            fileTitle={`Crop check ${label}`}
            build={build}
            layouts={kind === 'leaderboard'}
            showPointsToggle={kind === 'results'}
            titlePlaceholder={kind === 'matchups' ? 'TOP 8 MATCHUPS' : kind === 'results' ? 'TOP 8 RESULTS' : 'LEADERBOARD'}
          />
        )}
      </Panel>
    </div>
  );
}
