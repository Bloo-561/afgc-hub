// src/renderer/pages/EventPackPage.tsx
//
// Graphics → "Whole event": every game of one tournament in a list, with its Matchups, Results and
// Champion graphics. Tick the ones you want and save them all with one button; each is drawn the way
// the Top 8 tab would draw it (your saved players, characters, look and hashtags). Fix anything in
// the Top 8 tab, then come back and press Check again.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Checkbox, Group, Loader, Progress, Select, Text, Tooltip } from '@mantine/core';
import { IconCopy, IconDeviceFloppy, IconFolder, IconRefresh } from '@tabler/icons-react';
import type { StudioContext } from '../../shared/studio';
import { Panel } from '../components/ui';
import { notifyError, notifyOk } from '../lib/app-context';
import { studioCall } from '../studio/GraphicStudio';
import { packData, packPost, packSave, type PackData, type PackEvent, type PackKind, type PackTournament } from '../studio/pack';

interface Tournament extends PackTournament {
  slug?: string;
  end_at?: number;
  event_count?: number;
}
const inv = <T,>(channel: string, ...args: unknown[]) => window.afgc.invoke<T>(channel, ...args);
const KINDS: Array<{ kind: PackKind; label: string }> = [
  { kind: 'matchups', label: 'Top 8 Matchups' },
  { kind: 'results', label: 'Top 8 Results' },
  { kind: 'champion', label: 'Champion' },
];
const LAST = 'afgc.pack.tournament';
const DAY = 86400;
const fmtDay = (ts?: number) => (ts ? new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const fmtWhen = (ms: number) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

interface Row {
  ev: PackEvent;
  short: string;
  data: Partial<Record<PackKind, PackData>>;
  error?: string;
}

export default function EventPackPage() {
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [tid, setTid] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST);
    } catch {
      return null;
    }
  });
  const [rows, setRows] = useState<Row[]>([]);
  const [saved, setSaved] = useState<Record<string, number>>({});
  const [ticks, setTicks] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<{ done: number; total: number; label: string } | null>(null);
  const [folder, setFolder] = useState('');
  const [failed, setFailed] = useState<Record<string, string>>({});

  useEffect(() => {
    inv<Tournament[]>('tournament:getAll', { limit: 5000 })
      .then((list) => {
        const usable = (list || []).filter((t) => (t.event_count ?? 1) > 0);
        setTournaments(usable);
        const now = Date.now() / 1000;
        // The one you had open; else the latest one that has started.
        const started = usable.filter((t) => !t.slug?.startsWith('custom_') && (t.start_at || 0) <= now).sort((a, b) => (b.start_at || 0) - (a.start_at || 0));
        setTid((cur) => (cur && usable.some((t) => String(t.tournament_id) === cur) ? cur : started[0] ? String(started[0].tournament_id) : null));
      })
      .catch(notifyError);
  }, []);

  const tournament = tournaments.find((t) => String(t.tournament_id) === tid) || null;
  const over = !!tournament && Math.max(tournament.end_at || 0, (tournament.start_at || 0) + DAY) < Date.now() / 1000;
  const place = useMemo(() => (tournament ? { event: tournament.name, startAt: tournament.start_at ?? null, timezone: tournament.timezone ?? null } : null), [tournament]);

  const req = useRef(0);
  const load = useCallback(async () => {
    if (!tournament || !place) return;
    const id = ++req.current;
    setLoading(true);
    setFailed({});
    try {
      const t = await inv<{ events: PackEvent[] } | null>('tournament:get', tournament.tournament_id);
      const out: Row[] = [];
      for (const ev of t?.events || []) {
        const row: Row = { ev, short: '', data: {} };
        try {
          const m = await packData(ev.event_id, 'matchups');
          const r = await packData(ev.event_id, 'results');
          row.data = { matchups: m, results: r, champion: r };
          const ctx = await studioCall<StudioContext>('context', ev.event_id, tournament.name, m.top8.gameName || ev.game_name || '');
          row.short = ctx.gameShort || m.top8.gameName || ev.game_name || '';
        } catch (e) {
          row.error = (e as Error)?.message || String(e);
          row.short = ev.game_name || ev.name;
        }
        if (id !== req.current) return;
        out.push(row);
        setRows([...out]);
      }
      const done = await studioCall<Record<string, number>>('exported', place, out.map((r) => r.short));
      if (id !== req.current) return;
      setSaved(done);
      // Ticked to start with: finished graphics you haven't saved yet (results only once they're final).
      const next: Record<string, boolean> = {};
      for (const r of out)
        for (const { kind } of KINDS) {
          const d = r.data[kind];
          const final = kind === 'matchups' || over || d?.top8.source === 'saved';
          next[`${r.ev.event_id}|${kind}`] = !!d?.ready && final && !done[`${r.short}|${kind}`];
        }
      setTicks(next);
    } catch (e) {
      notifyError(e);
    } finally {
      if (id === req.current) setLoading(false);
    }
  }, [tournament, place, over]);

  useEffect(() => {
    setRows([]);
    setSaved({});
    setTicks({});
    if (tid) {
      try {
        localStorage.setItem(LAST, tid);
      } catch {
        /* not remembered */
      }
    }
    void load();
  }, [tid, tournaments.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const chosen = rows.flatMap((r) => KINDS.filter((k) => ticks[`${r.ev.event_id}|${k.kind}`] && r.data[k.kind]?.players.length === 8).map((k) => ({ r, ...k })));

  const saveAll = async () => {
    if (!tournament || !place || !chosen.length) return;
    const fails: Record<string, string> = {};
    let ok = 0;
    let dir = '';
    for (let i = 0; i < chosen.length; i++) {
      const { r, kind, label } = chosen[i];
      setBusy({ done: i, total: chosen.length, label: `${r.short} · ${label}` });
      try {
        // Read again as it's drawn, so an edit you just made in the Top 8 tab is in it.
        const res = await packSave(tournament, r.ev, kind);
        dir = res.folder;
        ok++;
      } catch (e) {
        fails[`${r.ev.event_id}|${kind}`] = (e as Error)?.message || String(e);
      }
    }
    setBusy(null);
    setFailed(fails);
    if (dir) setFolder(dir);
    setSaved(await studioCall<Record<string, number>>('exported', place, rows.map((r) => r.short)).catch(() => saved));
    setTicks((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v && !!fails[k]])));
    const bad = Object.keys(fails).length;
    if (ok) notifyOk(`Saved ${ok} graphic${ok === 1 ? '' : 's'}${bad ? `, ${bad} failed (see the list)` : ''}.`, 'Whole event saved');
    else if (bad) notifyError(new Error(Object.values(fails)[0]), 'Nothing was saved');
  };

  const copy = async (r: Row, kind: PackKind) => {
    if (!tournament) return;
    try {
      await navigator.clipboard.writeText(await packPost(tournament, r.ev, kind));
      notifyOk(`${r.short}: the ${kind === 'matchups' ? 'Top 8' : 'results'} post is on your clipboard.`, 'Copied');
    } catch (e) {
      notifyError(e);
    }
  };

  const options = useMemo(() => {
    const now = Date.now() / 1000;
    const opt = (t: Tournament) => ({ value: String(t.tournament_id), label: `${t.name}${t.slug?.startsWith('custom_') ? ' (custom)' : ''}${t.start_at ? ` · ${fmtDay(t.start_at)}` : ''}` });
    const byNew = [...tournaments].sort((a, b) => (b.start_at || 0) - (a.start_at || 0));
    const recent = byNew.filter((t) => (t.start_at || 0) <= now && (t.start_at || 0) > now - 14 * DAY);
    const coming = byNew.filter((t) => (t.start_at || 0) > now).reverse().slice(0, 40);
    const earlier = byNew.filter((t) => (t.start_at || 0) <= now - 14 * DAY).slice(0, 400);
    return [
      { group: 'Last two weeks', items: recent.map(opt) },
      { group: 'Coming up', items: coming.map(opt) },
      { group: 'Earlier', items: earlier.map(opt) },
    ].filter((g) => g.items.length);
  }, [tournaments]);

  return (
    <div>
      <Panel>
        <Group gap="md" align="flex-end" wrap="wrap">
          <Select label="Tournament" searchable data={options} value={tid} onChange={setTid} w={460} allowDeselect={false} maxDropdownHeight={420} />
          <Button variant="default" leftSection={<IconRefresh size={16} />} onClick={() => void load()} disabled={loading || !!busy} mb={1}>
            Check again
          </Button>
          <Button leftSection={<IconDeviceFloppy size={16} />} onClick={() => void saveAll()} disabled={!chosen.length || loading || !!busy} mb={1}>
            {chosen.length ? `Save ${chosen.length} graphic${chosen.length === 1 ? '' : 's'}` : 'Nothing ticked'}
          </Button>
          {folder && (
            <Button variant="default" leftSection={<IconFolder size={16} />} onClick={() => void studioCall('openFolder', folder, 'results').catch(notifyError)} mb={1}>
              Open folder
            </Button>
          )}
        </Group>
        {busy && (
          <div style={{ marginTop: 12 }}>
            <Text size="sm" mb={4}>
              Saving {busy.done + 1} of {busy.total}: {busy.label}
            </Text>
            <Progress value={(busy.done / busy.total) * 100} animated />
          </div>
        )}
      </Panel>

      <Panel title={tournament ? `${tournament.name}: ${rows.length} game${rows.length === 1 ? '' : 's'}` : 'Pick a tournament'}>
        <Text size="xs" c="dimmed" mb={10}>
          Each graphic uses what the Top 8 tab has for that game: the players and characters you set there, the look you picked (or your default look), and the hashtags. To change one, open it in the Top 8 tab, then press Check again here.
          {!over && ' This tournament is still running, so Results and Champion are only ticked for games you have already filled in.'}
        </Text>
        {rows.map((r) => (
          <div key={r.ev.event_id} style={{ display: 'grid', gridTemplateColumns: 'minmax(180px, 1.1fr) repeat(3, minmax(170px, 1fr)) auto', gap: 12, alignItems: 'center', padding: '10px 0', borderBottom: '1px solid var(--afgc-line-soft, #2a3350)' }}>
            <div style={{ minWidth: 0 }}>
              <Text fw={600} truncate>
                {r.short || r.ev.game_name || r.ev.name}
              </Text>
              <Text size="xs" c="dimmed" truncate>
                {r.error || r.ev.name}
              </Text>
            </div>
            {KINDS.map(({ kind, label }) => {
              const key = `${r.ev.event_id}|${kind}`;
              const d = r.data[kind];
              const at = saved[`${r.short}|${kind}`];
              const can = d?.players.length === 8;
              return (
                <div key={kind} style={{ minWidth: 0 }}>
                  <Checkbox label={label} checked={!!ticks[key] && !!can} disabled={!can || !!busy} onChange={(e) => setTicks((t) => ({ ...t, [key]: e.currentTarget.checked }))} />
                  <div style={{ marginLeft: 28, marginTop: 2 }}>
                    {failed[key] ? (
                      <Text size="xs" c="red">
                        Failed: {failed[key]}
                      </Text>
                    ) : at ? (
                      <Badge size="xs" color="green" variant="light">
                        Saved {fmtWhen(at)}
                      </Badge>
                    ) : null}
                    {d?.problems.length ? (
                      <Text size="xs" c={can ? 'yellow' : 'dimmed'}>
                        {d.problems.join(' · ')}
                      </Text>
                    ) : !at && d ? (
                      <Text size="xs" c="dimmed">
                        Ready
                      </Text>
                    ) : null}
                  </div>
                </div>
              );
            })}
            <Group gap={6} wrap="nowrap">
              <Tooltip label="Copy the Top 8 announcement post">
                <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} disabled={r.data.matchups?.players.length !== 8} onClick={() => void copy(r, 'matchups')}>
                  Top 8 post
                </Button>
              </Tooltip>
              <Tooltip label="Copy the results post">
                <Button size="xs" variant="default" leftSection={<IconCopy size={14} />} disabled={r.data.results?.players.length !== 8} onClick={() => void copy(r, 'results')}>
                  Results post
                </Button>
              </Tooltip>
            </Group>
          </div>
        ))}
        {loading && (
          <Group gap="xs" mt="sm">
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              Checking each game…
            </Text>
          </Group>
        )}
        {!loading && tournament && !rows.length && (
          <Text size="sm" c="dimmed">
            This tournament has no games in the app yet.
          </Text>
        )}
      </Panel>
    </div>
  );
}
