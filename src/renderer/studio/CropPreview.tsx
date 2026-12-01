// src/renderer/studio/CropPreview.tsx
//
// Graphics > Crops: how character art lands in the graphics.
//  - Face mode: place each character's face once; every graphic frames on it.
//  - In graphics: the real Top 8 / leaderboard graphics filled with a game's characters.
//  - Template crops: the backup PNG crops made from the Affinity templates on the Desktop.
import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, Group, Loader, SegmentedControl, Select, Stack, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { IconFolder, IconRefresh, IconSearch } from '@tabler/icons-react';
import { Panel } from '../components/ui';
import { notifyError, notifyOk } from '../lib/app-context';
import { CROP_SIZES } from './kit';
import CropGraphics from './CropGraphics';
import FaceMode from './FaceMode';

type View = 'faces' | 'graphics' | 'templates';

interface CropRow {
  name: string;
  rel: string;
  template: string;
  hasTemplate: boolean;
  crops: Record<string, string>;
  own: string[];
}

const SHAPES = ['436x218', '560x100', '288x96', '240x60', '472x472', '236x472', '145x218', '150x200', '300x200', '133x100'];
const GRAPHIC: Record<keyof typeof CROP_SIZES, string> = { matchups: 'Top 8 matchups', results: 'Top 8 results', champion: 'Champion', leaderboard: 'Leaderboards' };
const GAME_NAMES: Record<string, string> = {
  Avatar: 'Avatar', bbcf: 'BlazBlue CF', dbfz: 'DBFZ', dfci: 'DFCI', gbvsr: 'GBVS Rising', 'ggac+r': 'GG AC+R', ggst: 'GG Strive',
  mbaacc: 'MBAACC', mbtl: 'Melty Type Lumina', rev2: 'GG Xrd Rev 2', sg2nd: 'Skullgirls', Tokon: 'Marvel Tokon', uni2: 'UNI2',
};
const HELP: Record<View, string> = {
  faces: 'Drag a box over each character’s face once: every graphic, theme and team size frames on it. Saves by itself.',
  graphics: 'The real Top 8 and leaderboard graphics with this game’s characters, a page at a time. Zoom / move a whole part in the Character art box under the preview.',
  templates: 'Backup PNG crops from the Affinity templates on your Desktop. Only used for characters without a face, and your own crop folders always win.',
};

/** Which graphics draw a box of this shape (the app uses a crop for boxes within 8% of its shape). */
function usesOf(shape: string): string[] {
  const [w, h] = shape.split('x').map(Number);
  const out: string[] = [];
  for (const kind of Object.keys(CROP_SIZES) as Array<keyof typeof CROP_SIZES>) {
    const teams: number[] = [];
    for (const n of [1, 2, 3, 4] as const) {
      if (
        CROP_SIZES[kind][n].some((s) => {
          const [a, b] = s.split('x').map(Number);
          return Math.abs(Math.log(a / b / (w / h))) <= 0.08 && a * 0.75 <= w * 2 && b * 0.75 <= h * 2;
        })
      )
        teams.push(n);
    }
    if (teams.length) out.push(`${GRAPHIC[kind]} (${teams.map((t) => (t === 1 ? 'solo' : `${t}-char teams`)).join(', ')})`);
  }
  return out;
}

const invoke = <T,>(channel: string, ...args: unknown[]) => window.afgc.invoke<T>(channel, ...args);
const remember = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage not available */
  }
};
const recall = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export default function CropPreview() {
  const [games, setGames] = useState<Array<{ folder: string; count: number; done: number }> | null>(null);
  const [game, setGame] = useState<string | null>(() => recall('crops.game'));
  const [view, setView] = useState<View>(() => {
    const v = recall('crops.view');
    return v === 'graphics' || v === 'templates' ? v : 'faces';
  });
  const [tick, setTick] = useState(0);

  // Games the graphics can draw (with how many faces you've placed): read again when you switch view or game.
  const loadGames = () =>
    invoke<Array<{ folder: string; count: number; done: number }>>('studio:faceGames')
      .then((g) => {
        setGames(g);
        setGame((cur) => (cur && g.some((x) => x.folder === cur) ? cur : g[0]?.folder || null));
      })
      .catch((e) => {
        setGames([]);
        notifyError(e);
      });
  useEffect(() => {
    void loadGames();
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (game) remember('crops.game', game);
  }, [game]);

  const pickView = (v: View) => {
    setView(v);
    remember('crops.view', v);
  };
  const label = game ? GAME_NAMES[game] || game : '';

  return (
    <Stack gap="md">
      <Panel>
        <Group gap="sm" align="center" wrap="wrap">
          <Select
            w={260}
            value={game}
            onChange={setGame}
            data={(games || []).map((g) => ({ value: g.folder, label: `${GAME_NAMES[g.folder] || g.folder} · ${g.done}/${g.count} faces set` }))}
            placeholder={games === null ? 'Loading…' : 'Game'}
            allowDeselect={false}
          />
          <SegmentedControl
            value={view}
            onChange={(v) => pickView(v as View)}
            data={[
              { value: 'faces', label: 'Face mode' },
              { value: 'graphics', label: 'In graphics' },
              { value: 'templates', label: 'Template crops' },
            ]}
          />
          <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 240 }}>
            {HELP[view]}
          </Text>
        </Group>
      </Panel>

      {games === null ? (
        <Loader size="sm" />
      ) : !games.length || !game ? (
        <Text c="dimmed">No character art found in Assets\character images.</Text>
      ) : view === 'faces' ? (
        <FaceMode key={`${game}|${tick}`} folder={game} label={label} />
      ) : view === 'graphics' ? (
        <CropGraphics key={`${game}|${tick}`} folder={game} label={label} />
      ) : (
        <TemplateCrops game={game} onSynced={() => setTick((n) => n + 1)} />
      )}
    </Stack>
  );
}

/** The backup PNG crops for a game, one column per shape (hover a shape for the graphics that use it). */
function TemplateCrops({ game, onSynced }: { game: string; onSynced: () => void }) {
  const [rows, setRows] = useState<CropRow[] | null>(null);
  const [search, setSearch] = useState('');
  const [big, setBig] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const uses = useMemo(() => Object.fromEntries(SHAPES.map((s) => [s, usesOf(s)])), []);

  const load = () => {
    setRows(null);
    invoke<CropRow[]>('studio:cropPreview', game)
      .then(setRows)
      .catch((e) => {
        setRows([]);
        notifyError(e);
      });
  };
  useEffect(load, [game]); // eslint-disable-line react-hooks/exhaustive-deps

  const sync = async () => {
    setSyncing(true);
    try {
      const r = await invoke<{ copied: number }>('studio:cropSync');
      notifyOk(r.copied ? `Copied ${r.copied} new crop${r.copied === 1 ? '' : 's'} into Assets\\character images v2.` : 'No new exports: everything is up to date.');
      if (r.copied) {
        load();
        onSynced();
      }
    } catch (e) {
      notifyError(e);
    } finally {
      setSyncing(false);
    }
  };
  const open = (r: CropRow) => r.hasTemplate && void invoke('studio:cropOpen', r.template).catch(notifyError);
  const shown = (rows || []).filter((r) => !search || r.name.toLowerCase().includes(search.toLowerCase()));
  const H = big ? 96 : 52;

  return (
    <Panel
      title="Template crops"
      actions={
        <>
          <Button size="xs" variant="default" leftSection={<IconFolder size={14} />} onClick={() => invoke('studio:cropFolders', 'templates').catch(notifyError)}>
            Templates
          </Button>
          <Button size="xs" variant="default" leftSection={<IconFolder size={14} />} onClick={() => invoke('studio:cropFolders', 'v2').catch(notifyError)}>
            character images v2
          </Button>
          <Tooltip label="After AFGC - Export crops in Affinity: copy the new exports into Assets">
            <Button size="xs" leftSection={<IconRefresh size={14} />} loading={syncing} onClick={() => void sync()}>
              Pull in new exports
            </Button>
          </Tooltip>
        </>
      }
    >
      <Group gap="sm" mb="sm">
        <TextInput w={220} size="xs" leftSection={<IconSearch size={14} />} placeholder="Find a character" value={search} onChange={(e) => setSearch(e.currentTarget.value)} />
        <Switch size="xs" label="Bigger previews" checked={big} onChange={(e) => setBig(e.currentTarget.checked)} />
        <Text size="xs" c="dimmed">
          Click a character to open its Affinity template.
        </Text>
      </Group>
      {rows === null ? (
        <Loader size="sm" />
      ) : !rows.length ? (
        <Text size="sm" c="dimmed">
          No template crops for this game in Assets\character images v2.
        </Text>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: '8px 6px' }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', minWidth: 150 }}>
                  <Text size="xs" c="dimmed">
                    {shown.length} characters
                  </Text>
                </th>
                {SHAPES.map((s) => (
                  <th key={s} style={{ textAlign: 'left' }}>
                    <Tooltip multiline w={260} label={uses[s].length ? uses[s].join(' · ') : 'Not drawn at this shape right now'} withArrow>
                      <Text size="xs" fw={600} style={{ cursor: 'help', whiteSpace: 'nowrap' }}>
                        {s}
                      </Text>
                    </Tooltip>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.rel}>
                  <td style={{ verticalAlign: 'middle' }}>
                    <Text size="sm" fw={600} style={{ cursor: r.hasTemplate ? 'pointer' : 'default' }} onClick={() => open(r)}>
                      {r.name}
                    </Text>
                    {r.rel.includes('/') && (
                      <Text size="xs" c="dimmed">
                        {r.rel.split('/')[0]}
                      </Text>
                    )}
                    {r.own.length > 0 && (
                      <Tooltip label={`Your crops win in: ${r.own.join(', ')}`} withArrow>
                        <Badge size="xs" variant="light" mt={2}>
                          yours
                        </Badge>
                      </Tooltip>
                    )}
                  </td>
                  {SHAPES.map((s) => {
                    const [w, h] = s.split('x').map(Number);
                    const hh = Math.min(H, h);
                    const ww = Math.round((w / h) * hh);
                    return (
                      <td key={s} style={{ verticalAlign: 'middle' }}>
                        <div
                          onClick={() => open(r)}
                          title={`${r.name} · ${s}`}
                          style={{
                            width: ww,
                            height: hh,
                            borderRadius: 4,
                            cursor: r.hasTemplate ? 'pointer' : 'default',
                            background: r.crops[s] ? `#3c3c5a url(${r.crops[s]}) center / cover no-repeat` : 'repeating-linear-gradient(45deg,#2a2a38,#2a2a38 6px,#33334a 6px,#33334a 12px)',
                          }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
